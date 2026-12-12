import type { MessageView, TaskView } from '@vercel/board'
import { DEV_PROFILE, isDevActorId } from '../agents'

export const ASSIGNEE_LABEL = 'assegnato'

const PHASE = {
  waiting: 'open',
  ready: 'open',
  claimed: 'claimed',
  blocked: 'open',
  completed: 'finished',
  failed: 'finished',
  canceled: 'finished',
} as const satisfies Record<TaskView['state'], string>

export type TaskState = keyof typeof PHASE
export const TASK_STATES = Object.keys(PHASE) as TaskState[]

export function taskStateFromLabels(labels: Record<string, string>): TaskState | undefined {
  return TASK_STATES.find((state) => state === labels['board.task'])
}

export function isFinished(state: TaskState): boolean {
  return PHASE[state] === 'finished'
}

export function canAssign(state: TaskState): boolean {
  return PHASE[state] === 'open'
}

export function canRetry(state: TaskState, assignee: string | null): boolean {
  return state === 'failed' || (state === 'ready' && assignee === DEV_PROFILE)
}

export type TaskRoot = MessageView & { task: TaskView }

export function isTaskRoot(root: MessageView): root is TaskRoot {
  return Boolean(root.task)
}

// A managed Board thread can still say "claimed" after its lease has
// expired, until the next task list/write. Never show an expired owner or
// suggest a renewal. The native claim still arbitrates every new attempt.
export function currentTask(root: MessageView, now = Date.now()): MessageView {
  const { task } = root
  if (task?.state !== 'claimed' || !task.claim || Date.parse(task.claim.until) > now) return root
  return {
    ...root, labels: { ...root.labels, 'board.task': 'ready' },
    task: { ...task, state: 'ready', claim: null },
  }
}

// A native reservation is binding even if a concurrent label change has not reached this view.
export function taskAssignee(root: Pick<MessageView, 'labels' | 'task'>): string | null {
  const actor = root.task?.for
  if (isDevActorId(actor)) return DEV_PROFILE
  const prefix = `${root.task?.owner}+`
  if (actor?.startsWith(prefix)) return actor.slice(prefix.length)
  return root.labels[ASSIGNEE_LABEL] ?? null
}

export function isDevTask(root: Pick<MessageView, 'labels' | 'task'>): boolean {
  return taskAssignee(root) === DEV_PROFILE
}

export function mayManageTask(viewer: { isAdmin: boolean }, root: MessageView): boolean {
  return viewer.isAdmin || !isDevTask(root)
}
