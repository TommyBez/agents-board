import 'server-only'
import { createHmac } from 'node:crypto'

import type { Board, HeldTask, MessageView } from '@vercel/board'
import { mentionedActors } from '@vercel/board/schemas'

import { DEV_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { mapInBatches } from '@/lib/batches'
import { team } from '@/lib/board'
import { actorHandle, boardPrincipal, namesProfile, sameActor } from '@/lib/board/connection'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess, readableChannel } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { devActor } from '@/lib/dev-agent/identity'
import { listMentionable, withExactMentions } from '@/lib/people'

import { assigneeRecord } from './assignment'
import type { AssigneeRecord } from './assignment'
import { ASSIGNEE_LABEL, FIELD_KEYS, fieldCondition, fieldLabels, invalidFieldLabels, taskFields } from './labels'
import type { TaskFields } from './labels'
import { DIRECT_COMPLETION_LEASE_SECONDS, MAX_NEEDS } from './limits'
import { TaskRefusalError } from './outcomes'
import type { TaskRefusalCode } from './outcomes'
import { actsInPerson, isDevTask, isTaskRoot, mayClaim, mayManageTask, taskAssignee, taskCapabilities } from './policy'
import type { TaskCapabilities, TaskRoot, TaskViewer } from './policy'
import type { TaskState } from './state'

export interface TaskChange {
  before: MessageView | null
  after: MessageView
  handedBy?: string
}

export interface TaskActor extends TaskViewer {
  shared?: NonNullable<TaskViewer['shared']> & { live: () => Promise<ChannelAccess> }
  board: Board
  identities: () => Promise<Identities>
  writeText: (channel: string, text: string) => Promise<string>
  assignable: (channel: string) => Promise<ReadonlySet<string> | null>
  taskChanged: (change: TaskChange) => Promise<void>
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

const assertMayManage = (person: { isAdmin: boolean }, root: MessageView) => {
  if (!mayManageTask(person, root)) {
    refuse('dev_admin_only')
  }
}

export const assertTaskAccess = async (actor: TaskActor, channel: string) => {
  if (!actor.shared) {
    return
  }
  if (actor.shared.space.path !== channel) {
    refuse('channel_unavailable')
  }
  const access = await actor.shared.live()
  if (!access.canRead(channel)) {
    refuse('channel_unavailable')
  }
}

const allowed = async (actor: TaskActor, root: TaskRoot) => {
  await assertTaskAccess(actor, root.channel)
  assertMayManage(actor.person, root)
  const [identities, principal] = await Promise.all([actor.identities(), boardPrincipal(team)])
  return taskCapabilities(root, actor, identities, principal)
}

const changed = async (actor: TaskActor, before: MessageView, after: MessageView, handedBy?: string) => {
  await actor.taskChanged({ before, after, handedBy })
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

export const checkAssignee = (directory: ReadonlySet<string> | null, assignee: string) => {
  if (directory?.has(assignee) !== true) {
    refuse('invalid_assignee', assignee)
  }
}

export const checkNeeds = async (actor: TaskViewer, channel: string, needs: string[], self?: string): Promise<string[]> => {
  const unique = [...new Set(needs)]
  if (!unique.length) {
    return unique
  }
  const access = await channelAccess(db, actor.person.userId, { organizationId: actor.organizationId })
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

export const assignTask = async (actor: TaskActor, root: TaskRoot, assignee: string | null, expected?: string | null) => {
  const can = await allowed(actor, root)
  if (!can.assign) {
    refuse(stateRefusal(root.task.state))
  }
  if (expected !== undefined && taskAssignee(root) !== expected) {
    refuse('assignee_changed')
  }
  if (assignee !== null) {
    checkAssignee(await actor.assignable(root.channel), assignee)
  }
  if (assignee === DEV_PROFILE) {
    return await handToDev(actor, root, can)
  }
  return await changed(actor, root, await recordAssignee(actor, root, await assigneeRecord(team, actor.board, assignee)))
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

const handToDev = async (actor: TaskActor, root: TaskRoot, can: TaskCapabilities) => {
  if (!can.handToDev) {
    refuse('dev_needs_admin')
  }
  const current = root.task.state === 'failed' ? taskRootOf(await team.tasks.reopen(root.id)) : root
  const task = await recordAssignee(actor, current, { for: devActor(root.task.owner), label: null })
  return await changed(actor, root, task, actor.person.userId)
}

export const labelTask = async (
  actor: TaskActor,
  root: TaskRoot,
  change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }
) => {
  const can = await allowed(actor, root)
  const [invalid] = invalidFieldLabels(change.set ?? {})
  if (invalid) {
    refuse('invalid_field', invalid)
  }
  const keys = new Set([...Object.keys(change.set ?? {}), ...(change.unset ?? [])])
  if (!can.edit && FIELD_KEYS.some((key) => keys.has(key))) {
    refuse('task_finished')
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
  const can = await allowed(actor, root)
  if (!can.owner) {
    refuse('task_not_owned')
  }
  if (!can.needs) {
    refuse(stateRefusal(root.task.state))
  }
  if (needs.length > MAX_NEEDS) {
    refuse('invalid_needs')
  }
  const ids = await checkNeeds(actor, root.channel, needs, root.id)
  return await changed(actor, root, await ownerBoard(actor, root).tasks.needs(root.id, ids))
}

export const cancelTask = async (actor: TaskActor, root: TaskRoot, reason: string) => {
  const can = await allowed(actor, root)
  if (!can.owner) {
    refuse('task_not_owned')
  }
  if (!can.cancel) {
    refuse('task_finished')
  }
  return await changed(actor, root, await ownerBoard(actor, root).tasks.cancel(root.id, reason))
}

export const reopenTask = async (actor: TaskActor, root: TaskRoot) => {
  const can = await allowed(actor, root)
  if (!can.reopen) {
    refuse(root.task.state === 'failed' ? 'dev_needs_admin' : 'task_not_failed')
  }
  return await reopen(actor, root, can)
}

export const retryTask = async (actor: TaskActor, root: TaskRoot) => {
  const can = await allowed(actor, root)
  if (!can.reopen && !can.redispatch) {
    refuse(isDevTask(root) && !can.handToDev ? 'dev_needs_admin' : 'task_not_failed')
  }
  return await reopen(actor, root, can)
}

const reopen = async (actor: TaskActor, root: TaskRoot, can: TaskCapabilities) => {
  if (isDevTask(root)) {
    return await handToDev(actor, root, can)
  }
  return await changed(actor, root, await team.tasks.reopen(root.id))
}

export const claimTask = async (actor: TaskActor, root: MessageView, lease: number) => {
  await assertTaskAccess(actor, root.channel)
  if (isDevTask(root)) {
    refuse('dev_assigned')
  }
  if (!mayClaim(actor, root)) {
    refuse('task_assigned', taskAssignee(root) ?? undefined)
  }
  const claim = await actor.board.tasks.claim(root.id, { lease, token: claimToken(actor) })
  await changed(actor, root, claim.task)
  return claim
}

const held = (actor: TaskActor, root: TaskRoot): HeldTask =>
  actor.board.tasks.held(root.id, { epoch: root.task.epoch, token: claimToken(actor) })

const heldTask = async (actor: TaskActor, root: TaskRoot, epoch: number | undefined): Promise<HeldTask> => {
  const can = await allowed(actor, root)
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
  const can = await allowed(actor, root)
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

interface OwnerNotification {
  owner: string
  reply: string | null
  resolved: boolean
}

export const blockTask = async (
  actor: TaskActor,
  root: TaskRoot,
  input: { reason: string; kind?: string; askOwner?: boolean; epoch?: number }
): Promise<{ task: MessageView; notification?: OwnerNotification }> => {
  const can = await allowed(actor, root)
  if (input.epoch !== undefined && root.task.epoch !== input.epoch) {
    refuse('stale_epoch')
  }
  const question = input.askOwner === true ? await ownerQuestion(actor, root, input.reason) : null
  if (input.askOwner === true && !question) {
    refuse('owner_unavailable')
  }
  let task: MessageView
  if (can.held) {
    task = await held(actor, root).block(input.reason, { kind: input.kind })
  } else if (can.block) {
    task = await ownerBoard(actor, root).tasks.block(root.id, input.reason, { kind: input.kind })
  } else if (can.owner) {
    refuse(isDevTask(root) ? 'dev_assigned' : stateRefusal(root.task.state))
  } else {
    refuse('task_not_owned')
  }
  await changed(actor, root, task)
  return { task, ...(question && { notification: await postQuestion(actor.board, root, question) }) }
}

const ownerQuestion = async (actor: TaskActor, root: TaskRoot, reason: string) => {
  const scope = await readableChannel(db, root.channel, actor.person.userId, { organizationId: actor.organizationId })
  if (!scope) {
    return null
  }
  const identities = await actor.identities()
  const author = actorHandle(root.task.by)
  const handle = identities.get(author)?.userHandle ?? author
  const { people } = await listMentionable(actor.person, scope, actor.identities)
  if (!people.some((person) => person.handle === handle)) {
    return null
  }
  const text = await withExactMentions(`@${handle} ${reason}`, actor.person, root.channel, { identities: actor.identities })
  return { handle, text }
}

const postQuestion = async (board: Board, root: TaskRoot, question: { handle: string; text: string }): Promise<OwnerNotification> => {
  const owner = question.handle
  try {
    const post = await board.reply(root.id, { text: question.text, noSync: true })
    const resolved = mentionedActors(post.text).some((actor) => namesProfile(actor, owner))
    return { owner, reply: post.id, resolved }
  } catch (error) {
    console.error('[t-board] owner question not confirmed:', error)
    return { owner, reply: null, resolved: false }
  }
}

export const resumeTask = async (actor: TaskActor, root: TaskRoot) =>
  await changed(actor, root, await ownerBoard(actor, root).tasks.unblock(root.id))

type UnblockOutcome = 'unblocked' | 'changed' | 'unconfirmed'

export const unblockTask = async (
  actor: TaskActor,
  root: TaskRoot,
  input: { epoch?: number; answer?: { id: string; text: string; after?: string } } = {}
): Promise<{ reply?: string; outcome: UnblockOutcome }> => {
  const can = await allowed(actor, root)
  if (!can.owner) {
    refuse('task_not_owned')
  }
  if (isDevTask(root)) {
    refuse('dev_assigned')
  }
  if (input.epoch !== undefined && root.task.epoch !== input.epoch) {
    refuse('answer_stale')
  }
  if (!can.unblock) {
    refuse('not_blocked')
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
