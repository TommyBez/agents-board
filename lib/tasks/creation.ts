import 'server-only'
import { BoardError, createTasksInChunks } from '@vercel/board'
import type { Board, MessageView, NewTaskOptions, TaskInBatch } from '@vercel/board'

import { mapInBatches } from '@/lib/batches'
import { team } from '@/lib/board'
import { asBoardError } from '@/lib/board/errors'

import { boardPrincipal, profileActor } from '../board/connection'
import { writeIn } from '../board/grants'
import { receiversIn } from './actor'
import type { TaskActor } from './actor'
import { assertTaskAccess, checkAssignee, claimToken, followTask } from './commands'
import { MAX_NEEDS } from './limits'
import { TaskRefusalError } from './outcomes'
import { actsInPerson } from './permissions'

interface StepInput {
  key?: string
  text: string
  needs: string[]
  assignee: string | null
  labels?: Record<string, string>
  noSync?: boolean
}

const assignment = async (assignee: string | null) => (assignee === null ? undefined : profileActor(await boardPrincipal(team), assignee))

export const planBatch = async (actor: TaskActor, channel: string, steps: StepInput[]): Promise<TaskInBatch[]> => {
  const receivers = await receiversIn(actor, channel)
  const keys = new Set(steps.flatMap((step) => (step.key === undefined ? [] : [step.key])))
  if (keys.size !== steps.filter((step) => step.key !== undefined).length) {
    throw new TaskRefusalError('duplicate_key')
  }
  if (steps.some((step) => step.needs.length > MAX_NEEDS || (step.key !== undefined && step.needs.includes(step.key)))) {
    throw new TaskRefusalError('invalid_needs')
  }
  for (const { assignee } of steps) {
    if (assignee !== null) {
      checkAssignee(receivers, assignee)
    }
  }
  return await mapInBatches(steps, 8, async (step) => {
    const [text, assigned] = await Promise.all([actor.writeText(channel, step.text), assignment(step.assignee)])
    return {
      ...(step.key === undefined ? {} : { key: step.key }),
      text,
      needs: [...new Set(step.needs)].map((need) => (keys.has(need) ? { key: need } : need)),
      for: assigned,
      labels: step.labels,
      ...(step.noSync === true ? { noSync: true } : {}),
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
      await followTask(actor.space, { before: null, after, handedBy })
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
  if (input.claim !== undefined && assignee === null && actor.space.side === 'client') {
    throw new TaskRefusalError('task_assigned')
  }
  if (assignee !== null) {
    checkAssignee(await receiversIn(actor, channel), assignee)
  }
  if (input.claim !== undefined && assignee !== null && assignee !== actor.profile) {
    throw new TaskRefusalError('claim_assigned')
  }
  return {
    needs: [...new Set(input.needs)],
    claim: input.claim === undefined ? {} : { claim: true, lease: input.claim, token: claimToken(actor) },
    for: await assignment(assignee),
    labels: input.labels,
  }
}

export const createTask = async (
  actor: TaskActor,
  channel: string,
  input: NewTask & Pick<NewTaskOptions, 'id' | 'noSync'> & { text: string; attachments: () => Promise<NewTaskOptions['attachments']> }
) => {
  const { needs, claim, for: reserved, labels } = await routing(actor, channel, input)
  const attachments = await input.attachments()
  const text = await actor.writeText(channel, input.text)
  await assertTaskAccess(actor, channel)
  const created = await actor.board.tasks.create(channel, {
    text,
    needs,
    ...(reserved === undefined ? {} : { for: reserved }),
    labels,
    id: input.id,
    ...(attachments ? { attachments } : {}),
    ...(input.noSync === true ? { noSync: true } : {}),
    ...claim,
  })
  await tasksCreated(actor, [created.claim?.task ?? created.task])
  return created
}

export const promoteThread = async (actor: TaskActor, original: MessageView, id: string, input: NewTask) => {
  if (original.id !== id || original.deleted) {
    throw new TaskRefusalError('not_a_root')
  }
  if (original.task) {
    throw new TaskRefusalError('already_a_task')
  }
  const route = await routing(actor, original.channel, input)
  await assertTaskAccess(actor, original.channel)
  const created = await writeIn(actor.board, actor.profile, original.channel).tasks.create(
    { re: original.id },
    { needs: route.needs, for: route.for, ...route.claim }
  )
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
