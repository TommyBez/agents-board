import type { MessageView, TaskView } from '@vercel/board'

export const TASK_STATE = {
  waiting: { phase: 'open', lane: 'hold', review: false, name: 'Waiting', plural: 'Waiting', tone: 'bg-[#fff3d8] text-[#8d5705]' },
  ready: { phase: 'open', lane: 'todo', review: false, name: 'To do', plural: 'To do', tone: 'bg-[#eef0f6] text-[#535e77]' },
  claimed: { phase: 'claimed', lane: 'doing', review: false, name: 'In progress', plural: 'In progress', tone: 'bg-accent text-primary' },
  blocked: { phase: 'open', lane: 'hold', review: true, name: 'Blocked', plural: 'Blocked', tone: 'bg-[#ffebe9] text-[#ae3732]' },
  completed: { phase: 'finished', lane: 'closed', review: false, name: 'Done', plural: 'Done', tone: 'bg-[#dbf5e9] text-[#126948]' },
  failed: { phase: 'finished', lane: 'hold', review: true, name: 'Failed', plural: 'Failed', tone: 'bg-[#ffebe9] text-destructive' },
  canceled: {
    phase: 'finished',
    lane: 'closed',
    review: false,
    name: 'Canceled',
    plural: 'Canceled',
    tone: 'bg-muted text-muted-foreground line-through',
  },
} as const satisfies Record<TaskView['state'], { phase: string; lane: LaneId; review: boolean; name: string; plural: string; tone: string }>

export type TaskState = keyof typeof TASK_STATE
const isTaskState = (state: string): state is TaskState => Object.hasOwn(TASK_STATE, state)
export const TASK_STATES = Object.keys(TASK_STATE).filter(isTaskState)

export const AWAITING_APPROVAL = 'awaiting_approval'
export const RETRY_WITH_DEV = 'Try again with Dev'

type LaneId = 'todo' | 'doing' | 'hold' | 'closed'

const LANE = {
  todo: { id: 'todo', name: 'To do', tone: 'bg-slate-400' },
  doing: { id: 'doing', name: 'In progress', tone: 'bg-primary' },
  hold: { id: 'hold', name: 'Waiting', tone: 'bg-amber-500' },
  closed: { id: 'closed', name: 'Closed', tone: 'bg-emerald-500' },
} as const satisfies { [Id in LaneId]: { id: Id; name: string; tone: string } }

export const LANES = [LANE.todo, LANE.doing, LANE.hold, LANE.closed] as const

export const isFinished = (state: TaskState): boolean => TASK_STATE[state].phase === 'finished'

export const isOpen = (state: TaskState): boolean => TASK_STATE[state].phase === 'open'

export const needsReview = (state: TaskState): boolean => TASK_STATE[state].review

export const laneFor = (state: TaskState) => LANE[TASK_STATE[state].lane]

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
