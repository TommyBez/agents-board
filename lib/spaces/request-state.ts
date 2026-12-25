import type { TaskState } from '../tasks/state'
import { decisionPhase } from './decision-state'
import type { Decision } from './decisions'

export type RequestProgress = ReturnType<typeof requestProgress>

export const requestProgress = (task: { state: TaskState } | null, decision: Decision | undefined, me: { userId: string } | null) => {
  const state: TaskState | 'message' = task?.state ?? 'message'
  const phase = decision ? decisionPhase(decision) : null
  const open = phase === 'answered' || (state === 'blocked' && phase === 'waiting')
  const stalled = state === 'blocked' && (phase === null || phase === 'expired' || phase === 'unassigned' || phase === 'superseded')
  return { state, phase, stalled, decides: open && decision?.deciderId === me?.userId }
}
