import 'server-only'
import { BoardError, createTasksInChunks } from '@vercel/board'
import type { Board, MessageView, NewTaskOptions, TaskInBatch } from '@vercel/board'

import { DEV_PROFILE } from '@/lib/agents'
import { mapInBatches } from '@/lib/batches'
import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { asBoardError } from '@/lib/board/errors'
import { ensure } from '@/lib/refusals'

import { assigneeRecord } from './assignment'
import { assertTaskAccess, checkAssignee, checkNeeds, claimToken } from './commands'
import type { TaskActor } from './commands'
import { ASSIGNEE_LABEL, currentLabels } from './labels'
import { MAX_NEEDS } from './limits'
import { actsInPerson, mayInstructDev } from './policy'

interface StepInput {
  key?: string
  text: string
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  noSync?: boolean
}

const assignment = async (writer: Board, assignee: string | null, labels?: Record<string, string>) => {
  const record = await assigneeRecord(team, writer, assignee)
  return {
    for: record.for ?? undefined,
    labels: record.label === null ? labels : { ...labels, [ASSIGNEE_LABEL]: record.label },
  }
}

export const planBatch = async (actor: TaskActor, channel: string, steps: StepInput[]): Promise<TaskInBatch[]> => {
  const directory = await actor.assignable(channel)
  ensure(directory, 'channel_unavailable')
  const named = steps.flatMap(({ key }) => key ?? [])
  const keys = new Set(named)
  ensure(keys.size === named.length, 'duplicate_key')
  ensure(!steps.some((step) => step.needs.length > MAX_NEEDS || (step.key !== undefined && step.needs.includes(step.key))), 'invalid_needs')
  await checkNeeds(
    actor,
    channel,
    steps.flatMap((step) => step.needs).filter((need) => !keys.has(need))
  )
  for (const { assignee } of steps) {
    checkAssignee(directory, assignee)
  }
  return await mapInBatches(steps, 8, async (step) => {
    const [text, assigned] = await Promise.all([actor.writeText(channel, step.text), assignment(actor.board, step.assignee, step.labels)])
    return {
      ...assigned,
      key: step.key,
      text,
      needs: [...new Set(step.needs)].map((need) => (keys.has(need) ? { key: need } : need)),
      noSync: step.noSync,
    }
  })
}

export const createPlan = async (actor: TaskActor, channel: string, batch: TaskInBatch[], id: string | undefined) => {
  const tasks = await actor.board.tasks.createMany(channel, batch, { id })
  return { tasks, devStarted: await tasksCreated(actor, tasks) }
}

export const createResumablePlan = async (
  actor: TaskActor,
  channel: string,
  batch: TaskInBatch[],
  id: string,
  checkAccess: () => Promise<void>
) => {
  const createMany: Board['tasks']['createMany'] = async (path, chunk, options) => {
    await checkAccess()
    const tasks = await actor.board.tasks.createMany(path, chunk, options).catch((error: unknown) => {
      const failure = asBoardError(error)
      throw failure && !(error instanceof BoardError) ? new BoardError(failure.code, failure.message, failure.status, failure) : error
    })
    await tasksCreated(actor, tasks)
    return tasks
  }
  return await createTasksInChunks({ tasks: { createMany } }, channel, batch, { id })
}

const tasksCreated = async (actor: TaskActor, roots: MessageView[]): Promise<boolean> => {
  const handedBy = actsInPerson(actor) ? actor.person.userId : undefined
  const followUps = await Promise.allSettled(
    roots.map(async (after) => {
      await actor.taskChanged({ before: null, after, handedBy })
    })
  )
  const failed = followUps.find((result) => result.status === 'rejected')
  if (failed) {
    console.error('[t-board] could not follow up after task creation:', failed.reason)
  }
  return !failed
}

interface NewTask {
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  claim?: number
}

const routing = async (actor: TaskActor, channel: string, input: NewTask) => {
  const { assignee } = input
  const [needs, directory] = await Promise.all([
    checkNeeds(actor, channel, input.needs),
    assignee === null ? null : actor.assignable(channel),
  ])
  checkAssignee(directory, assignee)
  ensure(input.claim === undefined || assignee === null || assignee === actor.profile, 'claim_assigned')
  return {
    needs,
    ...(await assignment(actor.board, assignee, input.labels)),
    ...(input.claim !== undefined && { claim: true, lease: input.claim, token: claimToken(actor) }),
  }
}

export const createTask = async (
  actor: TaskActor,
  channel: string,
  input: NewTask & Pick<NewTaskOptions, 'id' | 'noSync'> & { text: string; attachments: () => Promise<NewTaskOptions['attachments']> }
) => {
  const route = await routing(actor, channel, input)
  const attachments = await input.attachments()
  const text = await actor.writeText(channel, input.text)
  await assertTaskAccess(actor, channel)
  const created = await actor.board.tasks.create(channel, {
    ...route,
    text,
    id: input.id,
    attachments,
    noSync: Boolean(actor.shared) || input.noSync,
  })
  await tasksCreated(actor, [created.claim?.task ?? created.task])
  return created
}

export const promoteThread = async (actor: TaskActor, original: MessageView, id: string, input: NewTask) => {
  ensure(original.id === id && !original.deleted, 'not_a_root')
  ensure(!original.task, 'already_a_task')
  const { labels, ...route } = await routing(actor, original.channel, input)
  ensure(input.assignee !== DEV_PROFILE || mayInstructDev(actor.person, original, await boardPrincipal(team)), 'dev_needs_admin')
  await assertTaskAccess(actor, original.channel)
  const created = await actor.board.tasks.create({ re: original.id }, route)
  const devStarted = await tasksCreated(actor, [created.task])
  let labeled = true
  if (labels && Object.keys(labels).length) {
    try {
      await actor.board.label(created.task.id, { set: labels, if: currentLabels(original.labels, Object.keys(labels)) })
    } catch (error) {
      console.error('[t-board] task saved without its labels:', error)
      labeled = false
    }
  }
  return { ...created, devStarted, labeled }
}
