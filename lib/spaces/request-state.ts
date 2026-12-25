import { TASK_STATE } from '../tasks/state'
import type { TaskState } from '../tasks/state'
import { decisionPhase } from './decision-state'
import type { DecisionRecord } from './decision-state'

export type RequestProgress = ReturnType<typeof requestProgress>

export const requestProgress = (task: { state: TaskState } | null, decision: DecisionRecord | undefined, me: { userId: string } | null) => {
  const state: TaskState | 'message' = task?.state ?? 'message'
  const phase = decision ? decisionPhase(decision) : null
  const open = phase === 'answered' || (state === 'blocked' && phase === 'waiting')
  return { state, phase, decides: open && decision?.deciderId === (me?.userId ?? null) }
}

const STATES = {
  message: { label: 'Messaggio', tone: 'bg-muted text-muted-foreground', icon: 'message' },
  waiting: { label: TASK_STATE.waiting.name, tone: TASK_STATE.waiting.tone, icon: 'paused' },
  ready: { label: 'Da prendere', tone: TASK_STATE.ready.tone, icon: 'ready' },
  claimed: { label: 'In lavorazione', tone: TASK_STATE.claimed.tone, icon: 'working' },
  blocked: { label: 'Attende decisione', tone: 'bg-amber-50 text-amber-900', icon: 'question' },
  completed: { label: 'Consegnata', tone: TASK_STATE.completed.tone, icon: 'delivered' },
  failed: { label: TASK_STATE.failed.name, tone: TASK_STATE.failed.tone, icon: 'paused' },
  canceled: { label: TASK_STATE.canceled.name, tone: TASK_STATE.canceled.tone, icon: 'paused' },
} as const satisfies Record<RequestProgress['state'], { label: string; tone: string; icon: string }>

export type RequestIcon = (typeof STATES)[RequestProgress['state']]['icon']

export const isStalled = ({ state, phase }: Pick<RequestProgress, 'state' | 'phase'>): boolean =>
  state === 'blocked' && (phase === null || phase === 'expired' || phase === 'unassigned' || phase === 'superseded')

export const requestState = (progress: RequestProgress): { label: string; tone: string; icon: RequestIcon } => {
  const { state, phase, decides } = progress
  const shown = STATES[state]
  if (isStalled(progress)) {
    return { ...shown, label: 'Da rivedere' }
  }
  if (phase === 'answered') {
    return { ...shown, label: 'Ripresa in attesa', ...(decides && { tone: STATES.blocked.tone }) }
  }
  if (decides) {
    return { ...shown, label: 'Decidi tu' }
  }
  if (state === 'blocked' && phase === 'revision') {
    return { ...shown, label: 'Modifiche richieste' }
  }
  return shown
}
