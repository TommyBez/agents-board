import type { MessageView, TaskView } from '@vercel/board'

import { DEV_PROFILE, isDevActorId } from '../agents'
import type { Identities } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, profileOf } from '../board/connection'
import { ownsTaskInstructions } from '../dev-agent/tasks'
import { ASSIGNEE_LABEL } from './labels'
import { AWAITING_APPROVAL, currentTask, isFinished, isOpen } from './state'
import type { TaskState } from './state'

export type TaskRoot = MessageView & { task: TaskView }

export const isTaskRoot = (root: MessageView): root is TaskRoot => Boolean(root.task)

export const taskAssignee = (root: Pick<MessageView, 'labels' | 'task'>): string | null => {
  const actor = root.task?.for
  if (isDevActorId(actor)) {
    return DEV_PROFILE
  }
  const profile = typeof actor === 'string' && root.task ? profileOf(actor, root.task.owner) : null
  if (profile !== null) {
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
  if (!actsInPerson(viewer)) {
    return false
  }
  return creator === DEV_PROFILE ? viewer.person.isAdmin : identities.get(creator)?.userId === viewer.person.userId
}

export const mayClaim = (viewer: TaskViewer, root: Pick<MessageView, 'labels' | 'task'>): boolean => {
  if (isDevTask(root)) {
    return false
  }
  const assignee = taskAssignee(root)
  return (!viewer.shared && assignee === null) || assignee === viewer.profile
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

interface Standing {
  state: TaskState
  dev: boolean
  shared: boolean
  inPerson: boolean
  manage: boolean
  owner: boolean
  held: boolean
  claimant: boolean
  handToDev: boolean
}

const standingOn = (root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string): Standing => {
  const manage = mayManageTask(viewer.person, root)
  const inPerson = actsInPerson(viewer)
  return {
    state: root.task.state,
    dev: isDevTask(root),
    shared: Boolean(viewer.shared),
    inPerson,
    manage,
    owner: manage && (ownsTask(viewer, root, identities) || (viewer.shared?.space.manager === true && inPerson)),
    held: manage && holdsClaim(viewer, root),
    claimant: manage && mayClaim(viewer, root),
    handToDev: mayHandToDev(viewer, root, principal),
  }
}

const workCapabilities = ({ state, dev, shared, manage, owner, held, claimant }: Standing) => {
  const ready = state === 'ready'
  const blocked = state === 'blocked'
  return {
    claim: ready && claimant,
    complete: held || (ready && manage && (claimant || dev)),
    block: held || (!shared && owner && !dev && (ready || state === 'waiting')),
    answerInThread: manage && dev && blocked,
    unblock: !shared && owner && !dev && blocked,
  }
}

const planningCapabilities = ({ state, shared, inPerson, manage, owner }: Standing) => ({
  needs: !shared && owner && isOpen(state),
  assign: manage && isOpen(state) && (!shared || (owner && inPerson && state === 'ready')),
  edit: !shared && manage && !isFinished(state),
  cancel: owner && !isFinished(state) && (!shared || inPerson),
})

const retryCapabilities = ({ state, dev, shared, inPerson, manage, owner, handToDev }: Standing) => {
  const reopen = manage && (!shared || (owner && inPerson)) && state === 'failed' && (!dev || handToDev)
  return { reopen, redispatch: dev && handToDev && (state === 'ready' || reopen) }
}

export type TaskCapabilities = ReturnType<typeof taskCapabilities>

export const taskCapabilities = (root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string) => {
  const standing = standingOn(root, viewer, identities, principal)
  const { manage, owner, held, handToDev } = standing
  return {
    manage,
    owner,
    held,
    handToDev,
    revise: mayRevise(viewer, root),
    ...workCapabilities(standing),
    ...planningCapabilities(standing),
    ...retryCapabilities(standing),
  }
}
