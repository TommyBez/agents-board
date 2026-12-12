// Eve imports this module by relative path: no 'server-only', no '@/' alias.
import type { MessageView, TaskView } from '@vercel/board'

// Every fact about a Board task state, for the server and the UI. A failed task is finished: nobody
// can claim, assign or edit it until it is reopened. It still needs review, so boards show it on hold.
export const TASK_STATE = {
  waiting: { phase: 'open', lane: 'hold', review: false, name: 'In attesa', plural: 'In attesa', tone: 'bg-[#fff3d8] text-[#8d5705]' },
  ready: { phase: 'open', lane: 'todo', review: false, name: 'Da fare', plural: 'Da fare', tone: 'bg-[#eef0f6] text-[#535e77]' },
  claimed: { phase: 'claimed', lane: 'doing', review: false, name: 'In corso', plural: 'In corso', tone: 'bg-accent text-primary' },
  blocked: { phase: 'open', lane: 'hold', review: true, name: 'Bloccato', plural: 'Bloccati', tone: 'bg-[#ffebe9] text-[#ae3732]' },
  completed: { phase: 'finished', lane: 'closed', review: false, name: 'Fatto', plural: 'Fatti', tone: 'bg-[#dbf5e9] text-[#126948]' },
  failed: { phase: 'finished', lane: 'hold', review: true, name: 'Fallito', plural: 'Falliti', tone: 'bg-[#ffebe9] text-destructive' },
  canceled: { phase: 'finished', lane: 'closed', review: false, name: 'Annullato', plural: 'Annullati', tone: 'bg-muted text-muted-foreground line-through' },
} as const satisfies Record<TaskView['state'], { phase: string; lane: LaneId; review: boolean; name: string; plural: string; tone: string }>

export type TaskState = keyof typeof TASK_STATE
export const TASK_STATES = Object.keys(TASK_STATE) as TaskState[]

type LaneId = 'todo' | 'doing' | 'hold' | 'closed'

export const LANES = [
  { id: 'todo', name: 'Da fare', tone: 'bg-slate-400' },
  { id: 'doing', name: 'In corso', tone: 'bg-primary' },
  { id: 'hold', name: 'In attesa', tone: 'bg-amber-500' },
  { id: 'closed', name: 'Chiusi', tone: 'bg-emerald-500' },
] as const satisfies readonly { id: LaneId; name: string; tone: string }[]

export function isFinished(state: TaskState): boolean {
  return TASK_STATE[state].phase === 'finished'
}

/** Nobody holds it and it is not finished: it can be assigned, and its dependencies changed. */
export function isOpen(state: TaskState): boolean {
  return TASK_STATE[state].phase === 'open'
}

/** Blocked or failed: someone has to decide how it goes on. */
export function needsReview(state: TaskState): boolean {
  return TASK_STATE[state].review
}

export function laneFor(state: TaskState) {
  return LANES.find((lane) => lane.id === TASK_STATE[state].lane)!
}

// A managed Board thread can still say "claimed" after its lease has
// expired, until the next task list/write. Never show an expired owner or
// suggest a renewal. The native claim still arbitrates every new attempt.
export function currentTask<T extends Pick<MessageView, 'task' | 'labels'>>(root: T, now = Date.now()): T {
  const { task } = root
  if (task?.state !== 'claimed' || !task.claim || Date.parse(task.claim.until) > now) return root
  return {
    ...root, labels: { ...root.labels, 'board.task': 'ready' },
    task: { ...task, state: 'ready', claim: null },
  }
}
