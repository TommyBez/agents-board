import type { MessageView, TaskView } from '@vercel/board'

import { DEV_PROFILE, isDevActorId } from '../agents'
import type { Identities } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, profileOf } from '../board/connection'
import { ownsTaskInstructions } from '../dev-agent/tasks'
import { ASSIGNEE_LABEL } from './labels'
import { AWAITING_APPROVAL, currentTask, isFinished, isOpen } from './state'

export type TaskRoot = MessageView & { task: TaskView }

export const isTaskRoot = (root: MessageView | null | undefined): root is TaskRoot => Boolean(root?.task)

export const taskAssignee = (root: MessageView): string | null => {
  const actor = root.task?.for
  if (isDevActorId(actor)) {
    return DEV_PROFILE
  }
  const profile = typeof actor === 'string' && root.task ? profileOf(actor, root.task.owner) : null
  return profile ?? root.labels[ASSIGNEE_LABEL] ?? null
}

export const isDevTask = (root: MessageView): boolean => taskAssignee(root) === DEV_PROFILE

export const mayManageTask = (person: TaskPerson, root: MessageView): boolean => person.isAdmin || !isDevTask(root)

export const mayEditMessage = (person: TaskPerson, message: MessageView, principal: string): boolean =>
  isProfileAuthor(message.by, principal, person.handle) && mayManageTask(person, message)

export interface TaskPerson {
  userId: string
  handle: string
  isAdmin: boolean
}

export interface TaskViewer {
  shared?: { space: { path: string; manager: boolean } }
  profile: string
  person: TaskPerson
}

export const actsInPerson = (viewer: TaskViewer): boolean => viewer.profile === viewer.person.handle

export const mayClaim = (viewer: TaskViewer, root: MessageView): boolean => {
  const assignee = taskAssignee(root)
  return assignee !== DEV_PROFILE && ((!viewer.shared && assignee === null) || assignee === viewer.profile)
}

export const holdsClaim = (viewer: TaskViewer, root: TaskRoot): boolean => {
  const { claim } = currentTask(root).task
  return Boolean(claim && namesProfile(claim.actor, viewer.profile))
}

export const mayRevise = (viewer: TaskViewer, root: TaskRoot): boolean => {
  const { state, blocked } = root.task
  return Boolean(viewer.shared) && state === 'blocked' && blocked?.kind === AWAITING_APPROVAL && taskAssignee(root) === viewer.profile
}

export const mayInstructDev = (person: TaskPerson, message: MessageView, principal: string): boolean =>
  person.isAdmin && isProfileAuthor(message.by, principal, person.handle)

const standingOn = (root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string) => {
  const { profile, person, shared } = viewer
  const manage = mayManageTask(person, root)
  const inPerson = actsInPerson(viewer)
  const dev = isDevTask(root)
  const creator = actorHandle(root.task.by)
  const ownAgent = creator === DEV_PROFILE ? person.isAdmin : identities.get(creator)?.userId === person.userId
  const inCharge = inPerson && (ownAgent || shared?.space.manager === true)
  return {
    state: root.task.state,
    dev,
    shared: Boolean(shared),
    inPerson,
    manage,
    owner: manage && (dev || inCharge || creator === profile || creator === person.handle),
    held: manage && holdsClaim(viewer, root),
    claimant: mayClaim(viewer, root),
    handToDev: person.isAdmin && ownsTaskInstructions(root, principal, person.handle),
  }
}

type Standing = ReturnType<typeof standingOn>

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

const retryCapabilities = ({ state, dev, shared, inPerson, owner, handToDev }: Standing) => {
  const reopen = (!shared || (owner && inPerson)) && state === 'failed' && (!dev || handToDev)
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
