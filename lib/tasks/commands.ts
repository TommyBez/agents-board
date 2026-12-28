import 'server-only'
import { createHmac } from 'node:crypto'

import type { Board, HeldTask, MessageView } from '@vercel/board'

import { DEV_PROFILE, SYSTEM_HANDLE } from '@/lib/agents'
import { mapInBatches } from '@/lib/batches'
import { team } from '@/lib/board'
import { actorHandle, sameActor } from '@/lib/board/connection'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess, readableChannel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { devActor } from '@/lib/dev-agent/identity'
import { participants, withExactMentions } from '@/lib/spaces/directory'
import { contactOf } from '@/lib/spaces/membership'
import type { Contact } from '@/lib/spaces/membership'
import type { Participant, Space } from '@/lib/spaces/model'
import { planReminder } from '@/lib/spaces/reminders'

import { receiversIn } from './actor'
import type { TaskActor } from './actor'
import { assigneeRecord } from './assignment'
import type { AssigneeRecord } from './assignment'
import { askDecision, closeDecisions, currentDecision, withdrawDecision } from './decisions'
import type { Decision, Proposal } from './decisions'
import { ASSIGNEE_LABEL, FIELD_KEYS, fieldCondition, fieldLabels, invalidFieldLabels, taskFields } from './labels'
import type { TaskFields } from './labels'
import { DIRECT_COMPLETION_LEASE_SECONDS, MAX_NEEDS } from './limits'
import { TaskRefusalError } from './outcomes'
import type { TaskRefusalCode } from './outcomes'
import {
  actsInPerson,
  creatorOf,
  holdsClaim,
  isDevTask,
  isStopped,
  isTaskRoot,
  mayAnswer,
  speaksFor,
  taskAssignee,
  taskPermissions,
} from './permissions'
import type { TaskPermissions, TaskRoot, TaskViewer } from './permissions'
import { AWAITING_APPROVAL, isFinished, isOpen } from './state'
import type { TaskState } from './state'
import { ANSWERER_LABEL, stopOf } from './stops'

export interface TaskChange {
  before: MessageView | null
  after: MessageView
  handedBy?: string
}

const refuse: (code: TaskRefusalCode, subject?: string) => never = (code, subject) => {
  throw new TaskRefusalError(code, subject)
}

const stateRefusal = (state: TaskState): TaskRefusalCode => {
  if (state === 'claimed') {
    return 'task_claimed'
  }
  if (state === 'waiting') {
    return 'task_waiting'
  }
  if (state === 'blocked') {
    return 'task_blocked'
  }
  return 'task_finished'
}

export const taskRootOf = (message: MessageView): TaskRoot => {
  if (!isTaskRoot(message)) {
    refuse('not_a_task', message.id)
  }
  return message
}

export const assertTaskAccess = async (actor: TaskActor, channel: string) => {
  const access = await actor.live()
  if (!access.canRead(channel)) {
    refuse('channel_unavailable')
  }
}

export const permissionsOn = async (actor: TaskActor, root: TaskRoot, reads = true): Promise<TaskPermissions> => {
  if (reads) {
    await assertTaskAccess(actor, root.channel)
  }
  const [identities, decision] = await Promise.all([
    actor.identities(),
    isStopped(root) ? currentDecision(db, actor.space.id, root.id) : undefined,
  ])
  return taskPermissions(root, actor, { identities, decision, reads })
}

const changeRefusal = ({ frozen }: TaskPermissions, { task: { state } }: TaskRoot, changeable: boolean): TaskRefusalCode => {
  if (frozen) {
    return 'proposal_frozen'
  }
  return changeable ? 'task_not_owned' : stateRefusal(state)
}

export const followTask = async (space: Space, change: TaskChange): Promise<void> => {
  const { id, task } = change.after
  if (task?.state === 'canceled') {
    await closeDecisions(db, space.id, { taskId: id })
  }
  await devTaskChanged(change)
  if (task?.state === 'ready' || task?.state === 'blocked') {
    planReminder(space, id)
  }
}

const changed = async (actor: TaskActor, before: MessageView, after: MessageView, handedBy?: string) => {
  await followTask(actor.space, { before, after, handedBy })
  return after
}

const ownerBoard = (actor: TaskActor, root: TaskRoot): Board =>
  !actsInPerson(actor) && actorHandle(root.task.by) === actor.profile ? actor.board : team

export const claimToken = (actor: Pick<TaskViewer, 'profile'>): string => {
  const secret = process.env.BETTER_AUTH_SECRET ?? ''
  if (!secret) {
    throw new Error('Missing BETTER_AUTH_SECRET')
  }
  return createHmac('sha256', secret).update(`t-board-claim\n${actor.profile}`).digest('base64url')
}

export const checkAssignee = (receivers: Participant[], assignee: string) => {
  if (!receivers.some(({ handle }) => handle === assignee)) {
    refuse(assignee === DEV_PROFILE ? 'dev_takes_no_work' : 'invalid_assignee', assignee)
  }
}

export const checkNeeds = async (actor: TaskViewer, channel: string, needs: string[], self?: string): Promise<string[]> => {
  const unique = [...new Set(needs)]
  if (!unique.length) {
    return unique
  }
  const access = await channelAccess(db, actor.person.userId, { organizationId: actor.space.id })
  const dependencies = await mapInBatches(unique, 8, async (id) => ({ id, dependency: await rootContaining(id, access) }))
  for (const { id, dependency } of dependencies) {
    if (id === self) {
      refuse('invalid_needs')
    }
    if (!dependency) {
      refuse('not_found', id)
    }
    if (!dependency.task) {
      refuse('not_a_task', id)
    }
    if (dependency.id !== id) {
      refuse('need_is_reply')
    }
    if (dependency.deleted) {
      refuse('invalid_needs')
    }
    if (dependency.channel !== channel) {
      refuse('need_in_other_channel', id)
    }
  }
  return unique
}

export const assignTask = async (actor: TaskActor, root: TaskRoot, assignee: string | null, expected?: string | null, reads = true) => {
  const can = await permissionsOn(actor, root, reads)
  if (!can.assign) {
    refuse(changeRefusal(can, root, isOpen(root.task.state)))
  }
  if (expected !== undefined && taskAssignee(root) !== expected) {
    refuse('assignee_changed')
  }
  if (assignee !== null) {
    checkAssignee(await receiversIn(actor, root.channel, reads), assignee)
  }
  if (assignee === DEV_PROFILE) {
    return await handToDev(actor, root)
  }
  const task = await recordAssignee(actor, root, await assigneeRecord(team, actor.board, assignee))
  if (isDevTask(root)) {
    await takeQuestionFromDev(actor, root)
  }
  return await changed(actor, root, task)
}

const takeQuestionFromDev = async ({ space, identities }: TaskActor, root: TaskRoot) => {
  const { waitsFor = null } = stopOf(root) ?? {}
  if (waitsFor === null) {
    return
  }
  const [manager, known] = await Promise.all([contactOf(db, space.id, 'team'), identities()])
  if (manager && !mayAnswer(root, waitsFor, manager.handle, known)) {
    await passQuestion(space, root, manager)
  }
}

export const passQuestion = async (space: Pick<Space, 'id'>, { id, channel: path, task }: TaskRoot, manager: Contact) => {
  await team.label(id, { set: { [ANSWERER_LABEL]: manager.handle } })
  const channel = await readableChannel(db, path, manager.userId, { organizationId: space.id })
  if (channel && task.blocked) {
    const text = await withExactMentions(task.blocked.reason, space, channel, { to: manager.handle })
    await team.as(SYSTEM_HANDLE).reply(id, { text, noSync: true })
  }
}

export const recordAssignee = async (actor: Pick<TaskActor, 'board'>, root: TaskRoot, record: AssigneeRecord): Promise<MessageView> => {
  const label = root.labels[ASSIGNEE_LABEL] ?? null
  if (label !== record.label) {
    await actor.board.label(root.id, {
      ...(record.label === null ? { unset: [ASSIGNEE_LABEL] } : { set: { [ASSIGNEE_LABEL]: record.label } }),
      if: { [ASSIGNEE_LABEL]: label },
    })
  }
  const reserved = record.for === null ? root.task.for === null : sameActor(root.task.for, record.for)
  return reserved ? root : await team.tasks.assign(root.id, record.for)
}

const handToDev = async (actor: TaskActor, root: TaskRoot) => {
  const current = root.task.state === 'failed' ? taskRootOf(await team.tasks.reopen(root.id)) : root
  if (stopOf(root)?.kind === 'question') {
    await actor.board.label(root.id, { set: { [ANSWERER_LABEL]: actor.person.handle } })
  }
  const task = await recordAssignee(actor, current, { for: devActor(root.task.owner), label: null })
  return await changed(actor, root, task, actor.person.userId)
}

export const labelTask = async (
  actor: TaskActor,
  root: TaskRoot,
  change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }
) => {
  const can = await permissionsOn(actor, root)
  const [invalid] = invalidFieldLabels(change.set ?? {})
  if (invalid) {
    refuse('invalid_field', invalid)
  }
  const keys = new Set([...Object.keys(change.set ?? {}), ...(change.unset ?? [])])
  if (!can.edit && FIELD_KEYS.some((key) => keys.has(key))) {
    refuse(changeRefusal(can, root, !isFinished(root.task.state)))
  }
  await actor.board.label(root.id, change)
}

export const setFields = async (actor: TaskActor, root: TaskRoot, fields: TaskFields, expected: TaskFields) => {
  const current = taskFields(root.labels)
  if (FIELD_KEYS.some((key) => current[key] !== expected[key])) {
    refuse('fields_changed')
  }
  const set = fieldLabels(fields)
  const unset = FIELD_KEYS.filter((key) => !(key in set))
  await labelTask(actor, root, { set, unset, if: fieldCondition(root.labels) })
}

export const setNeeds = async (actor: TaskActor, root: TaskRoot, needs: string[]) => {
  const can = await permissionsOn(actor, root)
  if (!can.needs) {
    refuse(changeRefusal(can, root, isOpen(root.task.state)))
  }
  if (needs.length > MAX_NEEDS) {
    refuse('invalid_needs')
  }
  const ids = await checkNeeds(actor, root.channel, needs, root.id)
  return await changed(actor, root, await ownerBoard(actor, root).tasks.needs(root.id, ids))
}

export const cancelTask = async (actor: TaskActor, root: TaskRoot, reason: string, reads = true) => {
  const can = await permissionsOn(actor, root, reads)
  if (!can.cancel) {
    refuse(isFinished(root.task.state) ? 'task_finished' : 'task_not_owned')
  }
  return await changed(actor, root, await ownerBoard(actor, root).tasks.cancel(root.id, reason))
}

const retryRefusal = ({ handToDev: givesDevWork }: TaskPermissions, root: TaskRoot): TaskRefusalCode => {
  if (root.task.state === 'failed') {
    return 'task_not_owned'
  }
  return isDevTask(root) && !givesDevWork ? 'dev_takes_no_work' : 'task_not_failed'
}

export const reopenTask = async (actor: TaskActor, root: TaskRoot) => {
  const can = await permissionsOn(actor, root)
  if (!can.reopen) {
    refuse(retryRefusal(can, root))
  }
  return await reopen(actor, root)
}

export const retryTask = async (actor: TaskActor, root: TaskRoot) => {
  const can = await permissionsOn(actor, root)
  if (!can.reopen && !can.redispatch) {
    refuse(retryRefusal(can, root))
  }
  return await reopen(actor, root)
}

const reopen = async (actor: TaskActor, root: TaskRoot) => {
  if (!isDevTask(root)) {
    return await changed(actor, root, await team.tasks.reopen(root.id))
  }
  if (actor.agents.has(DEV_PROFILE)) {
    return await handToDev(actor, root)
  }
  const reopened = taskRootOf(await team.tasks.reopen(root.id))
  return await changed(actor, root, await recordAssignee(actor, reopened, { for: null, label: null }))
}

const refuseClaim: (actor: TaskActor, root: TaskRoot) => never = (actor, root) => {
  const { state } = root.task
  const assignee = taskAssignee(root)
  if (assignee === DEV_PROFILE) {
    refuse('dev_assigned')
  }
  if (assignee !== null && assignee !== actor.profile) {
    refuse('task_assigned', assignee)
  }
  refuse(state === 'ready' ? 'task_assigned' : stateRefusal(state))
}

export const claimTask = async (actor: TaskActor, root: TaskRoot, lease: number) => {
  const can = await permissionsOn(actor, root)
  if (!can.claim && !can.held) {
    refuseClaim(actor, root)
  }
  const claim = await actor.board.tasks.claim(root.id, { lease, token: claimToken(actor) })
  await changed(actor, root, claim.task)
  return claim
}

const held = (actor: TaskActor, root: TaskRoot): HeldTask =>
  actor.board.tasks.held(root.id, { epoch: root.task.epoch, token: claimToken(actor) })

const heldTask = async (actor: TaskActor, root: TaskRoot, epoch: number | undefined): Promise<HeldTask> => {
  const can = await permissionsOn(actor, root)
  if (epoch !== undefined && root.task.epoch !== epoch) {
    refuse('stale_epoch')
  }
  if (!can.held) {
    refuse('claim_not_held')
  }
  return held(actor, root)
}

export const renewTask = async (actor: TaskActor, root: TaskRoot, lease: number, epoch?: number) => {
  const claim = await heldTask(actor, root, epoch)
  return await claim.renew(lease)
}

export const releaseTask = async (actor: TaskActor, root: TaskRoot, epoch?: number) => {
  const claim = await heldTask(actor, root, epoch)
  return await changed(actor, root, await claim.release())
}

export const completeTask = async (actor: TaskActor, root: TaskRoot, result: string | undefined, epoch?: number) => {
  const claim = await heldTask(actor, root, epoch)
  return await changed(actor, root, await claim.complete(result))
}

export const failTask = async (actor: TaskActor, root: TaskRoot, reason: string, epoch?: number) => {
  const claim = await heldTask(actor, root, epoch)
  return await changed(actor, root, await claim.fail(reason))
}

export const completeNow = async (actor: TaskActor, root: TaskRoot, result: string, epoch: number) => {
  const can = await permissionsOn(actor, root)
  if (root.task.epoch !== epoch) {
    refuse('stale_epoch')
  }
  if (can.held) {
    return await changed(actor, root, await held(actor, root).complete(result))
  }
  if (!can.complete) {
    refuse(root.task.state === 'ready' ? 'task_assigned' : stateRefusal(root.task.state))
  }
  if (isDevTask(root) && root.task.for !== null) {
    await changed(actor, root, await recordAssignee(actor, root, { for: null, label: DEV_PROFILE }))
  }
  const claim = await actor.board.tasks.claim(root.id, { lease: DIRECT_COMPLETION_LEASE_SECONDS, token: claimToken(actor) })
  return await changed(actor, root, await claim.complete(result))
}

const questionRefusal = (root: TaskRoot): TaskRefusalCode => {
  const { state } = root.task
  if (isDevTask(root)) {
    return 'dev_assigned'
  }
  return state === 'ready' || state === 'waiting' ? 'task_not_owned' : stateRefusal(state)
}

const QUESTION = { kind: 'needs_input' }

const answererOf = async (actor: TaskActor, root: TaskRoot): Promise<string> => {
  const [access, identities] = await Promise.all([actor.live(), actor.identities()])
  const present = await participants(actor.space, { channel: access.at(root.channel), identities: actor.identities })
  const people = present.filter(({ kind }) => kind === 'human')
  const creator = creatorOf(root, identities)
  const readers = [people.find(({ handle }) => handle === creator), people.find(({ side, contact }) => side === 'team' && contact)].flatMap(
    (person) => (person ? [person.handle] : [])
  )
  const others = actsInPerson(actor) ? readers.filter((handle) => handle !== actor.profile) : readers
  return others.at(0) ?? readers.at(0) ?? refuse('owner_unavailable')
}

const postQuestion = async (actor: TaskActor, root: TaskRoot, waitsFor: string, question: string): Promise<string | null> => {
  try {
    const { id } = await actor.board.reply(root.id, {
      text: await actor.writeText(root.channel, `@${waitsFor} ${question}`),
      noSync: true,
    })
    return id
  } catch (error) {
    console.error('[t-board] question not posted:', error)
    return null
  }
}

export const askQuestion = async (
  actor: TaskActor,
  root: TaskRoot,
  { question, epoch }: { question: string; epoch?: number }
): Promise<{ task: MessageView; waitsFor: string; reply: string | null }> => {
  const can = await permissionsOn(actor, root)
  if (epoch !== undefined && root.task.epoch !== epoch) {
    refuse('stale_epoch')
  }
  if (!can.question) {
    refuse(questionRefusal(root))
  }
  const waitsFor = await answererOf(actor, root)
  await actor.board.label(root.id, { set: { [ANSWERER_LABEL]: waitsFor } })
  const task = can.held
    ? await held(actor, root).block(question, QUESTION)
    : await ownerBoard(actor, root).tasks.block(root.id, question, QUESTION)
  await changed(actor, root, task)
  return { task, waitsFor, reply: await postQuestion(actor, root, waitsFor, question) }
}

export const askForDecision = async (
  actor: TaskActor,
  root: TaskRoot,
  proposal: Proposal
): Promise<{ decision: Decision; notified: boolean }> => {
  await assertTaskAccess(actor, root.channel)
  const {
    decision,
    notified,
    root: asked,
  } = await askDecision(
    {
      db,
      board: actor.board,
      spaceId: actor.space.id,
      profile: actor.profile,
      mine: speaksFor(actor, await actor.identities()),
      holds: (current) => holdsClaim(actor, current),
      async hold(current) {
        const claim = await heldTask(actor, current, current.task.epoch)
        await claim.block('In attesa del referente.', { kind: AWAITING_APPROVAL })
      },
      async writeText(channel, text) {
        await assertTaskAccess(actor, channel)
        return await actor.writeText(channel, text)
      },
    },
    root,
    proposal
  )
  await changed(actor, root, asked)
  return { decision, notified }
}

export const withdrawRequest = async (actor: TaskActor, root: TaskRoot, epoch: number, reads = true): Promise<MessageView> => {
  const can = await permissionsOn(actor, root, reads)
  if (root.task.epoch !== epoch) {
    refuse('decision_stale')
  }
  if (!can.withdraw) {
    refuse(can.stopped ? 'task_not_owned' : 'not_blocked')
  }
  return await changed(actor, root, await withdrawDecision(db, team, actor.space.id, root.id))
}

const resumeTask = async (actor: TaskActor, root: TaskRoot) =>
  await changed(actor, root, await ownerBoard(actor, root).tasks.unblock(root.id))

type UnblockOutcome = 'unblocked' | 'changed' | 'unconfirmed'

export const unblockTask = async (
  actor: TaskActor,
  root: TaskRoot,
  input: { epoch?: number; answer?: { id: string; text: string; after?: string } } = {},
  reads = true
): Promise<{ reply?: string; outcome: UnblockOutcome }> => {
  const can = await permissionsOn(actor, root, reads)
  if (can.stopped) {
    refuse('decision_pending')
  }
  if (isDevTask(root)) {
    refuse('dev_assigned')
  }
  if (input.epoch !== undefined && root.task.epoch !== input.epoch) {
    refuse('answer_stale')
  }
  if (!can.unblock) {
    refuse(root.task.state === 'blocked' ? 'task_not_owned' : 'not_blocked')
  }
  if (!input.answer) {
    await resumeTask(actor, root)
    return { outcome: 'unblocked' }
  }
  const reply = await actor.board.reply(root.id, {
    ...input.answer,
    text: await actor.writeText(root.channel, input.answer.text),
    noSync: true,
  })
  try {
    const {
      message: { task: current },
    } = await actor.board.thread(root.id, { limit: 1 })
    if (current?.state !== 'blocked' || current.epoch !== root.task.epoch || current.blocked?.reason !== root.task.blocked?.reason) {
      return { reply: reply.id, outcome: 'changed' }
    }
    await resumeTask(actor, root)
    return { reply: reply.id, outcome: 'unblocked' }
  } catch (error) {
    console.error('[t-board] unblock not confirmed:', error)
    return { reply: reply.id, outcome: 'unconfirmed' }
  }
}
