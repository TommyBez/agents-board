import type { DecisionRecord } from '../tasks/decision-state'
import type { TaskRoot } from '../tasks/permissions'
import { TASK_STATE } from '../tasks/state'
import type { TaskState } from '../tasks/state'
import { stopOf, stopState } from '../tasks/stops'
import type { Stop } from '../tasks/stops'

export interface RequestProgress {
  state: TaskState | 'message'
  stop: Stop | null
  decides: boolean
}

export const requestProgress = (
  root: TaskRoot | undefined,
  decision: (DecisionRecord & { deciderId: string; handle: string }) | undefined,
  viewer: string | null
): RequestProgress => {
  const stop = root ? stopOf(root, decision) : null
  const answerable = decision?.status === 'answered' || (decision?.status === 'waiting' && stop?.kind === 'decision')
  return { state: root?.task.state ?? 'message', stop, decides: answerable && decision.deciderId === viewer }
}

const STATES = {
  message: { label: 'Messaggio', tone: 'bg-muted text-muted-foreground', icon: 'message' },
  waiting: { label: TASK_STATE.waiting.name, tone: TASK_STATE.waiting.tone, icon: 'paused' },
  ready: { label: 'Da prendere', tone: TASK_STATE.ready.tone, icon: 'ready' },
  claimed: { label: 'In lavorazione', tone: TASK_STATE.claimed.tone, icon: 'working' },
  blocked: { label: TASK_STATE.blocked.name, tone: TASK_STATE.blocked.tone, icon: 'question' },
  completed: { label: 'Consegnata', tone: TASK_STATE.completed.tone, icon: 'delivered' },
  failed: { label: TASK_STATE.failed.name, tone: TASK_STATE.failed.tone, icon: 'paused' },
  canceled: { label: TASK_STATE.canceled.name, tone: TASK_STATE.canceled.tone, icon: 'paused' },
} as const satisfies Record<RequestProgress['state'], { label: string; tone: string; icon: string }>

export type RequestIcon = (typeof STATES)[RequestProgress['state']]['icon']

export const isStalled = ({ stop }: Pick<RequestProgress, 'stop'>): boolean => stop?.kind === 'proposal'

export const requestState = ({ state, stop, decides }: RequestProgress): { label: string; tone: string; icon: RequestIcon } => {
  const shown = STATES[state]
  return stop ? { ...shown, ...stopState(stop, decides) } : shown
}
