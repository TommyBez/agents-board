import type { MessageView, TaskView } from '@vercel/board'
import { DEV_PROFILE, isDevActorId } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, ownsTaskInstructions, profileOf } from '../board/connection'
import type { Space } from '../spaces/model'
import type { Identities } from '../external-agents'
import { ASSIGNEE_LABEL } from './labels'
import { currentTask, isFinished, isOpen } from './state'

export type TaskRoot = MessageView & { task: TaskView }

export function isTaskRoot(root: MessageView): root is TaskRoot {
  return Boolean(root.task)
}

export function taskAssignee(root: Pick<MessageView, 'labels' | 'task'>): string | null {
  const actor = root.task?.for
  if (isDevActorId(actor)) return DEV_PROFILE
  const profile = actor && root.task ? profileOf(actor, root.task.owner) : null
  if (profile) return profile
  return root.labels[ASSIGNEE_LABEL] ?? null
}

export function isDevTask(root: Pick<MessageView, 'labels' | 'task'>): boolean {
  return taskAssignee(root) === DEV_PROFILE
}

export function mayManageTask(person: { isAdmin: boolean }, root: Pick<MessageView, 'labels' | 'task'>): boolean {
  return person.isAdmin || !isDevTask(root)
}

export function mayEditMessage(person: { isAdmin: boolean; handle: string }, message: Pick<MessageView, 'by' | 'labels' | 'task'>, principal: string): boolean {
  return isProfileAuthor(message.by, principal, person.handle) && mayManageTask(person, message)
}

export type TaskPerson = { userId: string; handle: string; isAdmin: boolean }

export interface TaskViewer {
  space?: Space
  profile: string
  person: TaskPerson
}

export function actsInPerson(viewer: TaskViewer): boolean {
  return viewer.profile === viewer.person.handle
}

function ownsTask(viewer: TaskViewer, root: TaskRoot, identities: Identities): boolean {
  const creator = actorHandle(root.task.by)
  if (creator === viewer.profile || creator === viewer.person.handle || isDevTask(root)) return true
  return actsInPerson(viewer) && identities.get(creator)?.userId === viewer.person.userId
}

export function mayClaim(viewer: TaskViewer, root: Pick<MessageView, 'labels' | 'task'>): boolean {
  if (isDevTask(root)) return false
  const assignee = taskAssignee(root)
  return (!viewer.space && !assignee) || assignee === viewer.profile
}

export function holdsClaim(viewer: TaskViewer, root: TaskRoot): boolean {
  const { claim } = currentTask(root).task
  return Boolean(claim && namesProfile(claim.actor, viewer.profile))
}

export function mayInstructDev(person: Pick<TaskViewer['person'], 'isAdmin' | 'handle'>, message: Pick<MessageView, 'by'>, principal: string): boolean {
  return person.isAdmin && isProfileAuthor(message.by, principal, person.handle)
}

function mayHandToDev(viewer: TaskViewer, root: TaskRoot, principal: string): boolean {
  return mayInstructDev(viewer.person, root, principal) && ownsTaskInstructions(root, principal, viewer.person.handle)
}

export type TaskCapabilities = ReturnType<typeof taskCapabilities>

export function taskCapabilities(root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string) {
  const { state } = root.task
  const manage = mayManageTask(viewer.person, root)
  const dev = isDevTask(root)
  const handToDev = mayHandToDev(viewer, root, principal)
  const owner = manage && (ownsTask(viewer, root, identities) || Boolean(viewer.space?.manager && actsInPerson(viewer)))
  const shared = Boolean(viewer.space)
  const held = manage && holdsClaim(viewer, root)
  const claimant = manage && mayClaim(viewer, root)
  const ready = state === 'ready'
  return {
    manage,
    owner,
    held,
    handToDev,
    claim: ready && claimant,
    complete: held || (ready && manage && (claimant || dev)),
    block: held || (!shared && owner && !dev && (ready || state === 'waiting')),
    unblock: !shared && owner && !dev && state === 'blocked',
    needs: !shared && owner && isOpen(state),
    assign: manage && isOpen(state) && (!shared || (owner && actsInPerson(viewer) && ready)),
    edit: !shared && manage && !isFinished(state),
    cancel: owner && !isFinished(state) && (!shared || actsInPerson(viewer)),
    reopen: manage && (!shared || (owner && actsInPerson(viewer))) && state === 'failed' && (!dev || handToDev),
    redispatch: dev && ready && handToDev,
  }
}
