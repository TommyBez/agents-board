import type { MessageView, TaskView } from '@vercel/board'
import { DEV_PROFILE, isDevActorId } from '../agents'
import { actorHandle, isProfileAuthor, namesProfile, ownsTaskInstructions, profileOf } from '../board/connection'
import type { Identities } from '../external-agents'
import { ASSIGNEE_LABEL } from './labels'
import { currentTask, isFinished, isOpen } from './state'

export type TaskRoot = MessageView & { task: TaskView }

export function isTaskRoot(root: MessageView): root is TaskRoot {
  return Boolean(root.task)
}

// A native reservation is binding even if a concurrent label change has not reached this view.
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

/** A person edits only their own messages here, and Dev's task roots only as administrator. */
export function mayEditMessage(person: { isAdmin: boolean; handle: string }, message: Pick<MessageView, 'by' | 'labels' | 'task'>, principal: string): boolean {
  return isProfileAuthor(message.by, principal, person.handle) && mayManageTask(person, message)
}

export type TaskPerson = { userId: string; handle: string; isAdmin: boolean }

/** Who looks at or acts on a task: a person in the web app, or one of their agent identities over MCP. */
export interface TaskViewer {
  /** The Board profile that acts. */
  profile: string
  person: TaskPerson
}

export function actsInPerson(viewer: TaskViewer): boolean {
  return viewer.profile === viewer.person.handle
}

/**
 * The owner decides about a task: its dependencies, holds and cancellation. A person answers for the
 * tasks their agents created, an agent for the ones its person created. Dev's tasks are the administrator's.
 */
function ownsTask(viewer: TaskViewer, root: TaskRoot, identities: Identities): boolean {
  const creator = actorHandle(root.task.by)
  if (creator === viewer.profile || creator === viewer.person.handle || isDevTask(root)) return true
  return actsInPerson(viewer) && identities.get(creator)?.userId === viewer.person.userId
}

// Older tasks route by label instead of a reservation. A label naming the person also lets their agents claim.
export function mayClaim(viewer: TaskViewer, root: Pick<MessageView, 'labels' | 'task'>): boolean {
  if (isDevTask(root)) return false
  const assignee = taskAssignee(root)
  return !assignee || assignee === viewer.profile || (!root.task?.for && assignee === viewer.person.handle)
}

export function holdsClaim(viewer: TaskViewer, root: TaskRoot): boolean {
  const { claim } = currentTask(root).task
  return Boolean(claim && namesProfile(claim.actor, viewer.profile))
}

/** Dev works only on the administrator's own instructions, handed over by the administrator. */
export function mayInstructDev(person: Pick<TaskViewer['person'], 'isAdmin' | 'handle'>, message: Pick<MessageView, 'by'>, principal: string): boolean {
  return person.isAdmin && isProfileAuthor(message.by, principal, person.handle)
}

function mayHandToDev(viewer: TaskViewer, root: TaskRoot, principal: string): boolean {
  return mayInstructDev(viewer.person, root, principal) && ownsTaskInstructions(root, principal, viewer.person.handle)
}

export type TaskCapabilities = ReturnType<typeof taskCapabilities>

/** What a viewer may do with a task as it is now. The commands enforce the same rules. */
export function taskCapabilities(root: TaskRoot, viewer: TaskViewer, identities: Identities, principal: string) {
  const { state } = root.task
  const manage = mayManageTask(viewer.person, root)
  const dev = isDevTask(root)
  const handToDev = mayHandToDev(viewer, root, principal)
  const owner = manage && ownsTask(viewer, root, identities)
  const held = manage && holdsClaim(viewer, root)
  const claimant = manage && mayClaim(viewer, root)
  const ready = state === 'ready'
  return {
    manage,
    owner,
    held,
    handToDev,
    claim: ready && claimant,
    /** Without a claim, the web app claims and completes at once. */
    complete: held || (ready && manage && (claimant || dev)),
    block: held || (owner && !dev && (ready || state === 'waiting')),
    // Dev resumes only through an authorized reply in its own thread.
    unblock: owner && !dev && state === 'blocked',
    needs: owner && isOpen(state),
    assign: manage && isOpen(state),
    edit: manage && !isFinished(state),
    cancel: owner && !isFinished(state),
    reopen: manage && state === 'failed' && (!dev || handToDev),
    /** The web app hands a ready Dev task back to Dev. */
    redispatch: dev && ready && handToDev,
  }
}
