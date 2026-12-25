import 'server-only'
import { decisionPhase } from '@/lib/spaces/decision-state'
import type { DecisionPhase } from '@/lib/spaces/decision-state'
import { decisionHistory } from '@/lib/spaces/decisions'
import type { Decision } from '@/lib/spaces/decisions'

const RENEW = 'Check the current task. If still blocked, the assignee must submit a new block_task with replaces set to this version.'
const INSTRUCTIONS: Record<DecisionPhase, string> = {
  preparing: 'The requester must retry the same block_task to confirm the hold.',
  waiting: 'Wait for the designated person to respond in T-Board.',
  unassigned: 'Ask the space manager to appoint a human contact, then renew the question.',
  answered: 'The decision is saved. Wait for delivery before doing more work.',
  resumed: 'Read the current task and its limits before claiming it again.',
  revision: RENEW,
  expired: RENEW,
  superseded: RENEW,
}

export const decisionView = (record: Decision) => {
  const phase = decisionPhase(record)
  return {
    version: record.version,
    question: record.question,
    consequence: record.consequence,
    requestedBy: record.requestedBy,
    side: record.side,
    decider: record.handle,
    status: record.status,
    expiresAt: record.expiresAt.toISOString(),
    choice: record.choice,
    answer: record.answer,
    decidedAt: record.decidedAt?.toISOString() ?? null,
    requiresHuman: phase === 'waiting' || phase === 'unassigned',
    expired: phase === 'expired',
    instruction: INSTRUCTIONS[phase],
  }
}

export const publicDecision = async (spaceId: string, taskId: string) => {
  const [record] = await decisionHistory(spaceId, taskId)
  return record === undefined ? null : decisionView(record)
}
