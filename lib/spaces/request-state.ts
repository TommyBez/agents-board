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

export const isStalled = ({ state, phase }: Pick<RequestProgress, 'state' | 'phase'>): boolean =>
  state === 'blocked' && (phase === null || phase === 'expired' || phase === 'unassigned' || phase === 'superseded')
