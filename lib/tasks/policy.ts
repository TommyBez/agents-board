import type { MessageView, TaskView } from '@vercel/board'

import { DEV_PROFILE, isDevActorId } from '../agents'
import type { Identities } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, profileOf } from '../board/connection'
import { ownsTaskInstructions } from '../dev-agent/tasks'
import { ASSIGNEE_LABEL } from './labels'
import { AWAITING_APPROVAL, currentTask, isFinished, isOpen } from './state'

export type TaskRoot = MessageView & { task: TaskView }

export const isTaskRoot = (root: MessageView): root is TaskRoot => Boolean(root.task)

export const taskAssignee = (root: Pick<MessageView, 'labels' | 'task'>): string | null => {
  const actor = root.task?.for
  if (isDevActorId(actor)) {
    return DEV_PROFILE
  }
  const profile = actor && root.task ? profileOf(actor, root.task.owner) : null
  if (profile) {
    return profile
  }
  return root.labels[ASSIGNEE_LABEL] ?? null
}

export const isDevTask = (root: Pick<MessageView, 'labels' | 'task'>): boolean => taskAssignee(root) === DEV_PROFILE

export const mayManageTask = (person: { isAdmin: boolean }, root: Pick<MessageView, 'labels' | 'task'>): boolean =>
  person.isAdmin || !isDevTask(root)

export const mayEditMessage = (
  person: { isAdmin: boolean; handle: string },
  message: Pick<MessageView, 'by' | 'labels' | 'task'>,
  principal: string
): boolean => isProfileAuthor(message.by, principal, person.handle) && mayManageTask(person, message)

export interface TaskPerson {
  userId: string
  handle: string
  isAdmin: boolean
}

export interface TaskViewer {
  organizationId: string
  shared?: { space: { path: string; manager: boolean } }
  profile: string
  person: TaskPerson
}

export const actsInPerson = (viewer: Pick<TaskViewer, 'profile' | 'person'>): boolean => viewer.profile === viewer.person.handle

const ownsTask = (viewer: TaskViewer, root: TaskRoot, identities: Identities): boolean => {
  const creator = actorHandle(root.task.by)
  if (creator === viewer.profile || creator === viewer.person.handle || isDevTask(root)) {
    return true
  }
  return actsInPerson(viewer) && identities.get(creator)?.userId === viewer.person.userId
}

export const mayClaim = (viewer: TaskViewer, root: Pick<MessageView, 'labels' | 'task'>): boolean => {
  if (isDevTask(root)) {
    return false
  }
  const assignee = taskAssignee(root)
  return (!viewer.shared && !assignee) || assignee === viewer.profile
}

export const holdsClaim = (viewer: TaskViewer, root: TaskRoot): boolean => {
  const { claim } = currentTask(root).task
  return Boolean(claim && namesProfile(claim.actor, viewer.profile))
}

export const mayRevise = (viewer: TaskViewer, root: TaskRoot): boolean => {
  const { state, blocked } = root.task
  return Boolean(viewer.shared) && state === 'blocked' && blocked?.kind === AWAITING_APPROVAL && taskAssignee(root) === viewer.profile
}

export const mayInstructDev = (
  person: Pick<TaskViewer['person'], 'isAdmin' | 'handle'>,
  message: Pick<MessageView, 'by'>,
  principal: string
): boolean => person.isAdmin && isProfileAuthor(message.by, principal, person.handle)

const mayHandToDev = (viewer: TaskViewer, root: TaskRoot, principal: string): boolean =>
  viewer.person.isAdmin && ownsTaskInstructions(root, principal, viewer.person.handle)

export type TaskCapabilities = ReturnType<typeof taskCapabilities>

export const taskCapabilities = (root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string) => {
  const { state } = root.task
  const manage = mayManageTask(viewer.person, root)
  const dev = isDevTask(root)
  const handToDev = mayHandToDev(viewer, root, principal)
  const owner = manage && (ownsTask(viewer, root, identities) || Boolean(viewer.shared?.space.manager && actsInPerson(viewer)))
  const shared = Boolean(viewer.shared)
  const held = manage && holdsClaim(viewer, root)
  const claimant = manage && mayClaim(viewer, root)
  const ready = state === 'ready'
  const reopen = manage && (!shared || (owner && actsInPerson(viewer))) && state === 'failed' && (!dev || handToDev)
  return {
    manage,
    owner,
    held,
    handToDev,
    claim: ready && claimant,
    complete: held || (ready && manage && (claimant || dev)),
    block: held || (!shared && owner && !dev && (ready || state === 'waiting')),
    revise: mayRevise(viewer, root),
    answerInThread: manage && dev && state === 'blocked',
    unblock: !shared && owner && !dev && state === 'blocked',
    needs: !shared && owner && isOpen(state),
    assign: manage && isOpen(state) && (!shared || (owner && actsInPerson(viewer) && ready)),
    edit: !shared && manage && !isFinished(state),
    cancel: owner && !isFinished(state) && (!shared || actsInPerson(viewer)),
    reopen,
    redispatch: dev && handToDev && (ready || reopen),
  }
}
