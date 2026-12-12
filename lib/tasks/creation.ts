import 'server-only'
import type { MessageView, NewTaskOptions, TaskInBatch } from '@vercel/board'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { assignment, assignmentDirectory } from './assignment'
import { checkAssignee, checkNeeds, claimToken, type TaskActor } from './commands'
import { MAX_NEEDS } from './limits'
import { TaskRefusal } from './outcomes'
import { actsInPerson, mayInstructDev } from './policy'

// New tasks from the web composer, thread promotion and MCP all pass the same checks, and Dev
// starts only after Board has committed them.

interface StepInput {
  /** A name for the step within the plan: other steps can need it. */
  key?: string
  text: string
  /** Keys of steps of this plan, or IDs of existing tasks of the same channel. */
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  noSync?: boolean
}

/** Validates a plan once and turns it into a Board batch. */
export async function planBatch(actor: TaskActor, channel: string, steps: StepInput[]): Promise<TaskInBatch[]> {
  const directory = await assignmentDirectory(channel, actor)
  if (!directory) throw new TaskRefusal('channel_unavailable')
  const keys = new Set(steps.flatMap((step) => (step.key ? [step.key] : [])))
  if (keys.size !== steps.filter((step) => step.key).length) throw new TaskRefusal('duplicate_key')
  if (steps.some((step) => step.needs.length > MAX_NEEDS || (step.key && step.needs.includes(step.key)))) {
    throw new TaskRefusal('invalid_needs')
  }
  await checkNeeds(
    actor,
    channel,
    steps.flatMap((step) => step.needs).filter((need) => !keys.has(need)),
  )
  const batch: TaskInBatch[] = []
  for (const step of steps) {
    const assignee = await checkAssignee(actor, channel, step.assignee, directory)
    batch.push({
      ...(step.key ? { key: step.key } : {}),
      text: await actor.writeText(channel, step.text),
      needs: [...new Set(step.needs)].map((need) => (keys.has(need) ? { key: need } : need)),
      ...(await assignment(actor.board, assignee, step.labels)),
      ...(step.noSync ? { noSync: true } : {}),
    })
  }
  return batch
}

/** Board validates the dependency graph and commits the whole plan, assignments included. */
export async function createPlan(actor: TaskActor, channel: string, batch: TaskInBatch[], id: string | undefined) {
  const tasks = await actor.board.tasks.createMany(channel, batch, { id })
  return { tasks, devStarted: await tasksCreated(actor, tasks) }
}

/**
 * Starts Dev on the new tasks reserved for it. Only the administrator's own writes hand work to Dev.
 * The tasks are saved either way: false means Dev has to be started with a retry.
 */
async function tasksCreated(actor: TaskActor, roots: MessageView[]): Promise<boolean> {
  const handedBy = actsInPerson(actor) ? actor.person.userId : undefined
  const starts = await Promise.allSettled(roots.map((root) => devTaskChanged({ before: null, after: root, handedBy })))
  const failed = starts.find((result) => result.status === 'rejected')
  if (failed) console.error('[bacheca] could not authorize Dev after task creation:', failed.reason)
  return !failed
}

interface NewTask {
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  /** Claim it at once, with this lease. */
  claim?: number
}

async function routing(actor: TaskActor, channel: string, input: NewTask) {
  const [needs, assignee] = await Promise.all([
    checkNeeds(actor, channel, input.needs),
    checkAssignee(actor, channel, input.assignee),
  ])
  if (input.claim !== undefined && assignee && assignee !== actor.profile) throw new TaskRefusal('claim_assigned')
  return {
    needs,
    assignee,
    claim: input.claim !== undefined ? { claim: true, lease: input.claim, token: claimToken(actor) } : {},
    ...(await assignment(actor.board, assignee, input.labels)),
  }
}

/** A new thread that is a task from the start. */
export async function createTask(
  actor: TaskActor,
  channel: string,
  input: NewTask & Pick<NewTaskOptions, 'id' | 'noSync'> & { text: string; attachments: () => Promise<NewTaskOptions['attachments']> },
) {
  const { needs, claim, for: reserved, labels } = await routing(actor, channel, input)
  const attachments = await input.attachments()
  const created = await actor.board.tasks.create(channel, {
    text: await actor.writeText(channel, input.text),
    needs,
    ...(reserved ? { for: reserved } : {}),
    labels,
    id: input.id,
    ...(attachments ? { attachments } : {}),
    ...(input.noSync ? { noSync: input.noSync } : {}),
    ...claim,
  })
  await tasksCreated(actor, [created.claim?.task ?? created.task])
  return created
}

/** An existing thread becomes a task as it is: its text stays its author's. */
export async function promoteThread(actor: TaskActor, original: MessageView, id: string, input: NewTask) {
  if (original.id !== id || original.deleted) throw new TaskRefusal('not_a_root')
  if (original.task) throw new TaskRefusal('already_a_task')
  const route = await routing(actor, original.channel, input)
  if (route.assignee === DEV_PROFILE && !mayInstructDev(actor.person, original, await boardPrincipal(team))) {
    throw new TaskRefusal('dev_needs_admin')
  }
  const created = await actor.board.tasks.create({ re: original.id }, { needs: route.needs, for: route.for, ...route.claim })
  const devStarted = await tasksCreated(actor, [created.task])
  let labeled = true
  if (route.labels && Object.keys(route.labels).length) {
    // Compare and set: someone may have labeled the thread since it was read.
    const expected = Object.fromEntries(Object.keys(route.labels).map((key) => [key, original.labels[key] ?? null]))
    try {
      await actor.board.label(created.task.id, { set: route.labels, if: expected })
    } catch (error) {
      console.error('[bacheca] task saved without its labels:', error)
      labeled = false
    }
  }
  return { ...created, devStarted, labeled }
}
