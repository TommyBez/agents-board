import type { MessageView, TaskView } from '@vercel/board'

export const LANES = [
  { id: 'todo', name: 'Da fare', tone: 'bg-slate-400' },
  { id: 'doing', name: 'In corso', tone: 'bg-primary' },
  { id: 'hold', name: 'In attesa', tone: 'bg-amber-500' },
  { id: 'closed', name: 'Chiusi', tone: 'bg-emerald-500' },
] as const

type LaneId = (typeof LANES)[number]['id']

export const TASK_STATE = {
  waiting: { lane: 'hold', name: 'In attesa', tone: 'bg-[#fff3d8] text-[#8d5705]' },
  ready: { lane: 'todo', name: 'Da fare', tone: 'bg-[#eef0f6] text-[#535e77]' },
  claimed: { lane: 'doing', name: 'In corso', tone: 'bg-accent text-primary' },
  blocked: { lane: 'hold', name: 'Bloccato', tone: 'bg-[#ffebe9] text-[#ae3732]' },
  completed: { lane: 'closed', name: 'Fatto', tone: 'bg-[#dbf5e9] text-[#126948]' },
  failed: { lane: 'hold', name: 'Fallito', tone: 'bg-[#ffebe9] text-destructive' },
  canceled: { lane: 'closed', name: 'Annullato', tone: 'bg-muted text-muted-foreground line-through' },
} satisfies Record<TaskView['state'], { lane: LaneId; name: string; tone: string }>

export type TaskState = keyof typeof TASK_STATE
export const TASK_STATES = Object.keys(TASK_STATE).filter((state): state is TaskState => Object.hasOwn(TASK_STATE, state))

export const AWAITING_APPROVAL = 'awaiting_approval'
export const RETRY_WITH_DEV = 'Riprova con Dev'

export const isFinished = (state: TaskState) => ['completed', 'failed', 'canceled'].includes(state)

export const isOpen = (state: TaskState) => state !== 'claimed' && !isFinished(state)

export const needsReview = (state: TaskState) => state === 'blocked' || state === 'failed'

export const currentTask = <T extends Pick<MessageView, 'task' | 'labels'>>(root: T, now = Date.now()): T => {
  const { task } = root
  if (task?.state !== 'claimed' || !task.claim || Date.parse(task.claim.until) > now) {
    return root
  }
  return {
    ...root,
    labels: { ...root.labels, 'board.task': 'ready' },
    task: { ...task, state: 'ready', claim: null },
  }
}
