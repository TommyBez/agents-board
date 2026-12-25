import type { TaskState } from '../tasks/state'
import { decisionPhase } from './decision-state'
import type { DecisionPhase, DecisionRecord } from './decision-state'

export interface RequestProgress {
  state: TaskState | 'message'
  phase: DecisionPhase | null
  decides: boolean
}

export const requestProgress = (
  state: RequestProgress['state'],
  decision: (DecisionRecord & { deciderId: string | null }) | undefined,
  viewer: string | null
): RequestProgress => {
  const phase = decision ? decisionPhase(decision) : null
  const open = phase === 'answered' || (state === 'blocked' && phase === 'waiting')
  return { state, phase, decides: open && decision?.deciderId === viewer }
}

export const isStalled = ({ state, phase }: Pick<RequestProgress, 'state' | 'phase'>): boolean =>
  state === 'blocked' && (phase === null || phase === 'expired' || phase === 'unassigned' || phase === 'superseded')
