import 'server-only'
import { BoardError, createTasksInChunks, type Board, type MessageView, type NewTaskOptions, type TaskInBatch } from '@vercel/board'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { asBoardError } from '@/lib/board/errors'
import { assigneeRecord } from './assignment'
import { assertTaskAccess, checkAssignee, checkNeeds, claimToken, type TaskActor } from './commands'
import { ASSIGNEE_LABEL } from './labels'
import { MAX_NEEDS } from './limits'
import { TaskRefusal } from './outcomes'
import { actsInPerson, mayInstructDev } from './policy'

interface StepInput {
  key?: string
  text: string
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  noSync?: boolean
}

async function assignment(writer: Board, assignee: string | null, labels?: Record<string, string>) {
  const record = await assigneeRecord(writer, assignee)
  return {
    ...(record.for ? { for: record.for } : {}),
    labels: record.label ? { ...labels, [ASSIGNEE_LABEL]: record.label } : labels,
  }
}

export async function planBatch(actor: TaskActor, channel: string, steps: StepInput[]): Promise<TaskInBatch[]> {
  const directory = await actor.assignable(channel)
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
    if (step.assignee !== null) checkAssignee(directory, step.assignee)
    batch.push({
      ...(step.key ? { key: step.key } : {}),
      text: await actor.writeText(channel, step.text),
      needs: [...new Set(step.needs)].map((need) => (keys.has(need) ? { key: need } : need)),
      ...(await assignment(actor.board, step.assignee, step.labels)),
      ...(step.noSync ? { noSync: true } : {}),
    })
  }
  return batch
}

export async function createPlan(actor: TaskActor, channel: string, batch: TaskInBatch[], id: string | undefined) {
  const tasks = await actor.board.tasks.createMany(channel, batch, { id })
  return { tasks, devStarted: await tasksCreated(actor, tasks) }
}

export async function createResumablePlan(actor: TaskActor, channel: string, batch: TaskInBatch[], id: string, checkAccess: () => Promise<void>) {
  const createMany: Board['tasks']['createMany'] = async (path, chunk, options) => {
    await checkAccess()
    const tasks = await actor.board.tasks.createMany(path, chunk, options).catch((error) => {
      const failure = asBoardError(error)
      throw failure && !(error instanceof BoardError) ? new BoardError(failure.code, failure.message, failure.status, failure) : error
    })
    await tasksCreated(actor, tasks)
    return tasks
  }
  return createTasksInChunks({ tasks: { createMany } }, channel, batch, { id })
}

async function tasksCreated(actor: TaskActor, roots: MessageView[]): Promise<boolean> {
  const handedBy = actsInPerson(actor) ? actor.person.userId : undefined
  const followUps = await Promise.allSettled(roots.map((after) => actor.taskChanged({ before: null, after, handedBy })))
  const failed = followUps.find((result) => result.status === 'rejected')
  if (failed) console.error('[t-board] could not follow up after task creation:', failed.reason)
  return !failed
}

interface NewTask {
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  claim?: number
}

async function routing(actor: TaskActor, channel: string, input: NewTask) {
  const { assignee } = input
  const [needs, directory] = await Promise.all([checkNeeds(actor, channel, input.needs), assignee === null ? null : actor.assignable(channel)])
  if (assignee !== null) checkAssignee(directory, assignee)
  if (input.claim !== undefined && assignee && assignee !== actor.profile) throw new TaskRefusal('claim_assigned')
  return {
    needs,
    claim: input.claim !== undefined ? { claim: true, lease: input.claim, token: claimToken(actor) } : {},
    ...(await assignment(actor.board, assignee, input.labels)),
  }
}

export async function createTask(
  actor: TaskActor,
  channel: string,
  input: NewTask & Pick<NewTaskOptions, 'id' | 'noSync'> & { text: string; attachments: () => Promise<NewTaskOptions['attachments']> },
) {
  const { needs, claim, for: reserved, labels } = await routing(actor, channel, input)
  const attachments = await input.attachments()
  const text = await actor.writeText(channel, input.text)
  await assertTaskAccess(actor, channel)
  const created = await actor.board.tasks.create(channel, {
    text,
    needs,
    ...(reserved ? { for: reserved } : {}),
    labels,
    id: input.id,
    ...(attachments ? { attachments } : {}),
    ...(actor.shared || input.noSync ? { noSync: true } : {}),
    ...claim,
  })
  await tasksCreated(actor, [created.claim?.task ?? created.task])
  return created
}

export async function promoteThread(actor: TaskActor, original: MessageView, id: string, input: NewTask) {
  if (original.id !== id || original.deleted) throw new TaskRefusal('not_a_root')
  if (original.task) throw new TaskRefusal('already_a_task')
  const route = await routing(actor, original.channel, input)
  if (input.assignee === DEV_PROFILE && !mayInstructDev(actor.person, original, await boardPrincipal(team))) {
    throw new TaskRefusal('dev_needs_admin')
  }
  await assertTaskAccess(actor, original.channel)
  const created = await actor.board.tasks.create({ re: original.id }, { needs: route.needs, for: route.for, ...route.claim })
  const devStarted = await tasksCreated(actor, [created.task])
  let labeled = true
  if (route.labels && Object.keys(route.labels).length) {
    const expected = Object.fromEntries(Object.keys(route.labels).map((key) => [key, original.labels[key] ?? null]))
    try {
      await actor.board.label(created.task.id, { set: route.labels, if: expected })
    } catch (error) {
      console.error('[t-board] task saved without its labels:', error)
      labeled = false
    }
  }
  return { ...created, devStarted, labeled }
}
