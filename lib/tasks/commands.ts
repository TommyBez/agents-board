import 'server-only'
import { createHmac } from 'node:crypto'
import type { Board, HeldTask, MessageView } from '@vercel/board'
import { mentionedActors } from '@vercel/board/schemas'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { actorHandle, boardPrincipal, namesProfile, sameActor } from '@/lib/board/connection'
import { readableThread } from '@/lib/board/threads'
import { channelAccess, readableChannel, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { devActor } from '@/lib/dev-agent/identity'
import type { Identities } from '@/lib/external-agents'
import { listMentionable, withExactMentions } from '@/lib/people'
import { assignmentDirectory, reservation } from './assignment'
import { ASSIGNEE_LABEL, FIELD_KEYS, fieldCondition, fieldLabels, type TaskFields } from './labels'
import { DIRECT_COMPLETION_LEASE_SECONDS, MAX_NEEDS } from './limits'
import { TaskRefusal, type TaskRefusalCode } from './outcomes'
import {
  actsInPerson,
  isDevTask,
  isTaskRoot,
  mayClaim,
  mayManageTask,
  taskAssignee,
  taskCapabilities,
  type TaskCapabilities,
  type TaskRoot,
  type TaskViewer,
} from './policy'
import type { TaskState } from './state'

export interface TaskActor extends TaskViewer {
  live?(): Promise<ChannelAccess>
  board: Board
  identities(): Promise<Identities>
  writeText(channel: string, text: string): Promise<string>
}

function refuse(code: TaskRefusalCode, subject?: string): never {
  throw new TaskRefusal(code, subject)
}

function stateRefusal(state: TaskState): TaskRefusalCode {
  if (state === 'claimed') return 'task_claimed'
  if (state === 'waiting') return 'task_waiting'
  if (state === 'blocked') return 'task_blocked'
  return 'task_finished'
}

export function taskRootOf(message: MessageView): TaskRoot {
  if (!isTaskRoot(message)) refuse('not_a_task', message.id)
  return message
}

export function assertMayManage(person: { isAdmin: boolean }, root: MessageView) {
  if (!mayManageTask(person, root)) refuse('dev_admin_only')
}

export async function assertTaskAccess(actor: TaskActor, channel: string) {
  if (!actor.space) return
  if (actor.space.path !== channel || !actor.live || !(await actor.live()).canRead(channel)) refuse('channel_unavailable')
}

async function allowed(actor: TaskActor, root: TaskRoot) {
  await assertTaskAccess(actor, root.channel)
  assertMayManage(actor.person, root)
  const [identities, principal] = await Promise.all([actor.identities(), boardPrincipal(team)])
  return taskCapabilities(root, actor, identities, principal)
}

async function changed(before: MessageView | null, after: MessageView) {
  await devTaskChanged({ before, after })
  return after
}

function ownerBoard(actor: TaskActor, root: TaskRoot): Board {
  return !actsInPerson(actor) && actorHandle(root.task.by) === actor.profile ? actor.board : team
}

export function claimToken(actor: TaskViewer): string {
  return createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(`t-board-claim\n${actor.profile}`).digest('base64url')
}

export async function checkAssignee(actor: TaskViewer, channel: string, assignee: string | null, directory?: Set<string> | null) {
  if (assignee === null) return null
  const allowed = directory === undefined ? await assignmentDirectory(channel, actor) : directory
  if (!allowed?.has(assignee)) refuse('invalid_assignee', assignee)
  return assignee
}

export async function checkNeeds(actor: TaskViewer, channel: string, needs: string[], self?: string): Promise<string[]> {
  const unique = [...new Set(needs)]
  let access: ChannelAccess | undefined
  for (const id of unique) {
    if (id === self) refuse('invalid_needs')
    access ??= await channelAccess(pool, actor.person.userId, { organizationId: actor.space?.id })
    const dependency = (await readableThread(id, access, { limit: 1 }))?.message
    if (!dependency) refuse('not_found', id)
    if (!dependency.task) refuse('not_a_task', id)
    if (dependency.id !== id) refuse('need_is_reply')
    if (dependency.deleted) refuse('invalid_needs')
    if (dependency.channel !== channel) refuse('need_in_other_channel', id)
  }
  return unique
}

export async function assignTask(actor: TaskActor, root: TaskRoot, assignee: string | null, expected?: string | null) {
  const can = await allowed(actor, root)
  if (!can.assign) refuse(stateRefusal(root.task.state))
  if (expected !== undefined && taskAssignee(root) !== expected) refuse('assignee_changed')
  await checkAssignee(actor, root.channel, assignee)
  if (assignee === DEV_PROFILE) return handToDev(actor, root, can)
  return reassign(actor, root, assignee)
}

function labelAssignee(board: Board, root: TaskRoot, before: string | null, assignee: string | null) {
  return board.label(root.id, {
    ...(assignee ? { set: { [ASSIGNEE_LABEL]: assignee } } : { unset: [ASSIGNEE_LABEL] }),
    if: { [ASSIGNEE_LABEL]: before },
  })
}

async function mirrorAssignee(board: Board, root: TaskRoot, before: string | null, assignee: string | null) {
  if (before === assignee) return true
  try {
    await labelAssignee(board, root, before, assignee)
    return true
  } catch (error) {
    console.error('[t-board] could not mirror assignment:', error)
    return false
  }
}

async function handToDev(actor: TaskActor, root: TaskRoot, can: TaskCapabilities) {
  if (!can.handToDev) refuse('dev_needs_admin')
  const current = root.task.state === 'failed' ? await team.tasks.reopen(root.id) : root
  const dev = devActor(root.task.owner)
  const task = sameActor(current.task?.for, dev) ? current : await team.tasks.assign(root.id, dev)
  await devTaskChanged({ before: root, after: task, handedBy: actor.person.userId })
  const mirrored = await mirrorAssignee(team.as(actor.person.handle), root, task.labels[ASSIGNEE_LABEL] ?? null, DEV_PROFILE)
  return { task, mirrored }
}

async function reassign(actor: TaskActor, root: TaskRoot, assignee: string | null) {
  const actorId = await reservation(actor.board, assignee)
  const before = root.labels[ASSIGNEE_LABEL] ?? null
  if (!assignee && before !== null) await labelAssignee(actor.board, root, before, null)
  const task = root.task.for === actorId ? root : await changed(root, await team.tasks.assign(root.id, actorId))
  const mirrored = assignee ? await mirrorAssignee(actor.board, root, before, assignee) : true
  return { task, mirrored }
}

export async function setFields(actor: TaskActor, root: TaskRoot, fields: TaskFields, expected: Record<string, string>) {
  const can = await allowed(actor, root)
  if (!can.edit) refuse('task_finished')
  const set = fieldLabels(fields)
  const unset = FIELD_KEYS.filter((key) => !(key in set))
  return actor.board.label(root.id, { set, unset, if: fieldCondition(expected) })
}

export async function setNeeds(actor: TaskActor, root: TaskRoot, needs: string[]) {
  const can = await allowed(actor, root)
  if (!can.owner) refuse('task_not_owned')
  if (!can.needs) refuse(stateRefusal(root.task.state))
  if (needs.length > MAX_NEEDS) refuse('invalid_needs')
  const ids = await checkNeeds(actor, root.channel, needs, root.id)
  return changed(root, await ownerBoard(actor, root).tasks.needs(root.id, ids))
}

export async function cancelTask(actor: TaskActor, root: TaskRoot, reason: string) {
  const can = await allowed(actor, root)
  if (!can.owner) refuse('task_not_owned')
  if (!can.cancel) refuse('task_finished')
  return changed(root, await ownerBoard(actor, root).tasks.cancel(root.id, reason))
}

export async function reopenTask(actor: TaskActor, root: TaskRoot) {
  const can = await allowed(actor, root)
  if (!can.reopen) refuse(root.task.state !== 'failed' ? 'task_not_failed' : 'dev_needs_admin')
  return reopen(actor, root, can)
}

export async function retryTask(actor: TaskActor, root: TaskRoot) {
  const can = await allowed(actor, root)
  if (!can.reopen && !can.redispatch) refuse(isDevTask(root) && !can.handToDev ? 'dev_needs_admin' : 'task_not_failed')
  return reopen(actor, root, can)
}

async function reopen(actor: TaskActor, root: TaskRoot, can: TaskCapabilities) {
  if (isDevTask(root)) return (await handToDev(actor, root, can)).task
  return changed(root, await team.tasks.reopen(root.id))
}

export async function claimTask(actor: TaskActor, root: MessageView, lease: number) {
  await assertTaskAccess(actor, root.channel)
  if (isDevTask(root)) refuse('dev_assigned')
  if (!mayClaim(actor, root)) refuse('task_assigned', taskAssignee(root)!)
  const claim = await actor.board.tasks.claim(root.id, { lease, token: claimToken(actor) })
  await changed(root, claim.task)
  return claim
}

function held(actor: TaskActor, root: TaskRoot): HeldTask {
  return actor.board.tasks.held(root.id, { epoch: root.task.epoch, token: claimToken(actor) })
}

async function heldTask(actor: TaskActor, root: TaskRoot, epoch: number | undefined): Promise<HeldTask> {
  const can = await allowed(actor, root)
  if (epoch !== undefined && root.task.epoch !== epoch) refuse('stale_epoch')
  if (!can.held) refuse('claim_not_held')
  return held(actor, root)
}

export async function renewTask(actor: TaskActor, root: TaskRoot, lease: number, epoch?: number) {
  return (await heldTask(actor, root, epoch)).renew(lease)
}

export async function releaseTask(actor: TaskActor, root: TaskRoot, epoch?: number) {
  return changed(root, await (await heldTask(actor, root, epoch)).release())
}

export async function completeTask(actor: TaskActor, root: TaskRoot, result: string | undefined, epoch?: number) {
  return changed(root, await (await heldTask(actor, root, epoch)).complete(result))
}

export async function failTask(actor: TaskActor, root: TaskRoot, reason: string, epoch?: number) {
  return changed(root, await (await heldTask(actor, root, epoch)).fail(reason))
}

export async function completeNow(actor: TaskActor, root: TaskRoot, result: string, epoch: number) {
  const can = await allowed(actor, root)
  if (root.task.epoch !== epoch) refuse('stale_epoch')
  if (can.held) return changed(root, await held(actor, root).complete(result))
  if (!can.complete) refuse(root.task.state === 'ready' ? 'task_assigned' : stateRefusal(root.task.state))
  if (isDevTask(root) && root.task.for) await changed(root, await team.tasks.assign(root.id, null))
  const claim = await actor.board.tasks.claim(root.id, { lease: DIRECT_COMPLETION_LEASE_SECONDS, token: claimToken(actor) })
  return changed(root, await claim.complete(result))
}

export interface OwnerNotification {
  owner: string
  reply: string | null
  resolved: boolean
}

export async function blockTask(
  actor: TaskActor,
  root: TaskRoot,
  input: { reason: string; kind?: string; askOwner?: boolean; epoch?: number },
): Promise<{ task: MessageView; notification?: OwnerNotification }> {
  const can = await allowed(actor, root)
  if (input.epoch !== undefined && root.task.epoch !== input.epoch) refuse('stale_epoch')
  const question = input.askOwner ? await ownerQuestion(actor, root, input.reason) : null
  if (input.askOwner && !question) refuse('owner_unavailable')
  let task: MessageView
  if (can.held) {
    task = await held(actor, root).block(input.reason, { kind: input.kind })
  } else if (can.block) {
    task = await ownerBoard(actor, root).tasks.block(root.id, input.reason, { kind: input.kind })
  } else {
    refuse(!can.owner ? 'task_not_owned' : isDevTask(root) ? 'dev_assigned' : stateRefusal(root.task.state))
  }
  await changed(root, task)
  return { task, ...(question && { notification: await postQuestion(actor.board, root, question) }) }
}

async function ownerQuestion(actor: TaskActor, root: TaskRoot, reason: string) {
  const scope = await readableChannel(pool, root.channel, actor.person.userId)
  if (!scope) return null
  const identities = await actor.identities()
  const author = actorHandle(root.task.by)
  const handle = identities.get(author)?.userHandle ?? author
  const directory = async () => identities
  const { people } = await listMentionable(actor.person, scope, directory)
  if (!people.some((person) => person.handle === handle)) return null
  const text = await withExactMentions(`@${handle} ${reason}`, actor.person, root.channel, { identities: directory })
  return { handle, text }
}

async function postQuestion(board: Board, root: TaskRoot, question: { handle: string; text: string }): Promise<OwnerNotification> {
  const owner = question.handle
  try {
    const post = await board.reply(root.id, { text: question.text, noSync: true })
    const resolved = mentionedActors(post.text).some((actor) => namesProfile(actor, owner))
    return { owner, reply: post.id, resolved }
  } catch {
    return { owner, reply: null, resolved: false }
  }
}

export type UnblockOutcome = 'unblocked' | 'changed' | 'unconfirmed'

export async function unblockTask(
  actor: TaskActor,
  root: TaskRoot,
  input: { epoch?: number; answer?: { id: string; text: string; after?: string } } = {},
): Promise<{ reply?: string; outcome: UnblockOutcome }> {
  const can = await allowed(actor, root)
  if (!can.owner) refuse('task_not_owned')
  if (isDevTask(root)) refuse('dev_assigned')
  if (input.epoch !== undefined && root.task.epoch !== input.epoch) refuse('answer_stale')
  const owner = ownerBoard(actor, root)
  if (actor.space) refuse('task_blocked')
  if (!input.answer) {
    await changed(root, await owner.tasks.unblock(root.id))
    return { outcome: 'unblocked' }
  }
  if (!can.unblock) refuse('not_blocked')
  const reply = await actor.board.reply(root.id, { ...input.answer, text: await actor.writeText(root.channel, input.answer.text), noSync: true })
  try {
    const current = (await actor.board.thread(root.id, { limit: 1 })).message.task
    if (current?.state !== 'blocked' || current.epoch !== root.task.epoch || current.blocked?.reason !== root.task.blocked?.reason) {
      return { reply: reply.id, outcome: 'changed' }
    }
    await changed(root, await owner.tasks.unblock(root.id))
    return { reply: reply.id, outcome: 'unblocked' }
  } catch {
    return { reply: reply.id, outcome: 'unconfirmed' }
  }
}
