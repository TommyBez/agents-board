import type { MessageView, TaskView } from '@vercel/board'

import { DEV_PROFILE, isDevActorId } from '../agents'
import type { Identities } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, profileOf } from '../board/connection'
import type { Space } from '../spaces/model'
import { decisionPhase, isOpenDecision } from './decision-state'
import type { DecisionRecord } from './decision-state'
import { ASSIGNEE_LABEL } from './labels'
import { AWAITING_APPROVAL, currentTask, isFinished, isOpen } from './state'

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

export interface TaskPerson {
  userId: string
  handle: string
}

export interface TaskViewer {
  space: Pick<Space, 'id' | 'side' | 'manager'>
  profile: string
  person: TaskPerson
  agents: ReadonlySet<string>
}

type AskedDecision = DecisionRecord & { requestedBy: string }

interface TaskFacts {
  identities: Identities
  decision?: AskedDecision
  reads?: boolean
}

export const actsInPerson = (viewer: Pick<TaskViewer, 'profile' | 'person'>): boolean => viewer.profile === viewer.person.handle

export const speaksFor =
  ({ profile, person }: Pick<TaskViewer, 'profile' | 'person'>, identities: Identities) =>
  (author: string): boolean =>
    author === profile || author === person.handle || identities.get(author)?.userId === person.userId

export const creatorOf = ({ task }: Pick<TaskRoot, 'task'>, identities: Identities): string => {
  const author = actorHandle(task.by)
  return identities.get(author)?.userHandle ?? author
}

export const mayAnswer = (root: TaskRoot, handle: string, manager: string, identities: Identities): boolean =>
  handle === manager || handle === creatorOf(root, identities)

export const holdsClaim = ({ profile }: Pick<TaskViewer, 'profile'>, root: TaskRoot): boolean => {
  const { claim } = currentTask(root).task
  return Boolean(claim && namesProfile(claim.actor, profile))
}

export const isStopped = ({ task }: Pick<TaskRoot, 'task'>): boolean => task.state === 'blocked' && task.blocked?.kind === AWAITING_APPROVAL

export const stoppedTasks = (messages: (MessageView | null | undefined)[]): string[] =>
  messages.flatMap((message) => (message && isTaskRoot(message) && isStopped(message) ? [message.id] : []))

export const isFrozen = (root: Pick<TaskRoot, 'task'>, decision: DecisionRecord | undefined): boolean =>
  isStopped(root) && decision !== undefined && isOpenDecision(decisionPhase(decision))

const standingOn = (root: TaskRoot, viewer: TaskViewer, { identities, decision, reads = true }: TaskFacts) => {
  const { space, profile, agents } = viewer
  const mine = speaksFor(viewer, identities)
  const assignee = taskAssignee(root)
  const team = space.side === 'team'
  const created = reads && mine(actorHandle(root.task.by))
  const stopped = isStopped(root)
  return {
    state: root.task.state,
    dev: isDevTask(root),
    manager: space.manager,
    created,
    owner: created || space.manager,
    editor: created || (reads && team),
    held: reads && holdsClaim(viewer, root),
    claimant: reads && (assignee === profile || (assignee === null && team)),
    handToDev: reads && agents.has(DEV_PROFILE),
    stopped,
    frozen: isFrozen(root, decision),
    asked: reads && stopped && decision !== undefined && mine(decision.requestedBy),
    decided: decision?.status === 'answered',
  }
}

type Standing = ReturnType<typeof standingOn>

const workPermissions = ({ state, dev, created, editor, held, claimant }: Standing) => {
  const ready = state === 'ready'
  const claim = ready && !dev && claimant
  return {
    claim,
    complete: held || claim || (ready && dev && editor),
    question: held || (created && !dev && (ready || state === 'waiting')),
  }
}

const stopPermissions = ({ state, dev, manager, owner, held, handToDev, stopped, asked, decided }: Standing) => {
  const waitsForAnswer = state === 'blocked' && !stopped
  return {
    ask: held || (asked && !decided),
    withdraw: asked || (stopped && manager),
    unblock: waitsForAnswer && !dev && owner,
    answerInThread: waitsForAnswer && dev && handToDev,
  }
}

const planningPermissions = ({ state, manager, owner, editor, frozen }: Standing) => ({
  assign: isOpen(state) && !frozen && (editor || manager),
  needs: isOpen(state) && !frozen && editor,
  edit: !isFinished(state) && !frozen && editor,
  cancel: !isFinished(state) && owner,
})

const retryPermissions = ({ state, dev, editor, handToDev }: Standing) => {
  const failed = state === 'failed'
  return {
    reopen: failed && editor,
    redispatch: dev && handToDev && (failed || state === 'ready'),
  }
}

export const taskPermissions = (root: TaskRoot, viewer: TaskViewer, facts: TaskFacts) => {
  const standing = standingOn(root, viewer, facts)
  const { held, stopped, frozen, handToDev } = standing
  return {
    held,
    stopped,
    frozen,
    handToDev,
    ...workPermissions(standing),
    ...stopPermissions(standing),
    ...planningPermissions(standing),
    ...retryPermissions(standing),
  }
}

export type TaskPermissions = ReturnType<typeof taskPermissions>

export const NO_PERMISSIONS: TaskPermissions = {
  held: false,
  stopped: false,
  frozen: false,
  handToDev: false,
  claim: false,
  complete: false,
  question: false,
  ask: false,
  withdraw: false,
  unblock: false,
  answerInThread: false,
  assign: false,
  needs: false,
  edit: false,
  cancel: false,
  reopen: false,
  redispatch: false,
}

export const instructsDev = (message: Pick<MessageView, 'labels' | 'task'>): boolean =>
  Boolean(message.task && !isFinished(message.task.state)) && isDevTask(message)

export const mayEditMessage = (
  { person, agents }: Pick<TaskViewer, 'person' | 'agents'>,
  message: Pick<MessageView, 'by' | 'labels' | 'task'>,
  principal: string
): boolean => isProfileAuthor(message.by, principal, person.handle) && (!instructsDev(message) || agents.has(DEV_PROFILE))
