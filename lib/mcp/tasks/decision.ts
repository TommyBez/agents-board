import 'server-only'
import { db } from '@/lib/db'
import { decisionPhase } from '@/lib/tasks/decision-state'
import type { DecisionPhase } from '@/lib/tasks/decision-state'
import { currentDecision } from '@/lib/tasks/decisions'
import type { Decision } from '@/lib/tasks/decisions'

const RENEW =
  'Check the current task. If still blocked, the person who asked, or one of their agents, must submit a new version with request_decision, with replaces set to this version, or withdraw this one.'
const INSTRUCTIONS: Record<DecisionPhase, string> = {
  preparing: 'The requester must retry the same request_decision to confirm the hold.',
  waiting: 'Wait for the designated person to respond in T-Board.',
  answered: 'The decision is saved. Wait for delivery before doing more work.',
  resumed: 'Read the current task and its limits before claiming it again.',
  revision: RENEW,
  expired: RENEW,
  superseded: RENEW,
  withdrawn: 'The request was withdrawn. Read the task and claim it again.',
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
    requiresHuman: phase === 'waiting',
    expired: phase === 'expired',
    instruction: INSTRUCTIONS[phase],
  }
}

export const publicDecision = async (spaceId: string, taskId: string) => {
  const record = await currentDecision(db, spaceId, taskId)
  return record ? decisionView(record) : null
}
