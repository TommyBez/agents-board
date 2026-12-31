import { decisionPhase } from './decision-state'
import type { DecisionRecord } from './decision-state'
import { isStopped } from './permissions'
import type { TaskRoot } from './permissions'

export const ANSWERER_LABEL = 'answerer'

export type Stop =
  | { kind: 'question'; waitsFor: string | null }
  | { kind: 'decision'; waitsFor: string }
  | { kind: 'delivery' | 'proposal' | 'edited'; waitsFor: null }

type AddressedDecision = DecisionRecord & { handle: string }

const EDITED_ON_BOARD = 'edited'

const decisionStop = (decision: AddressedDecision, now: Date): Stop => {
  const phase = decisionPhase(decision, now)
  if (phase === 'preparing' || phase === 'waiting') {
    return { kind: 'decision', waitsFor: decision.handle }
  }
  return { kind: phase === 'answered' ? 'delivery' : 'proposal', waitsFor: null }
}

export const stopOf = (root: Pick<TaskRoot, 'labels' | 'task'>, decision?: AddressedDecision, now = new Date()): Stop | null => {
  if (root.task.state !== 'blocked') {
    return null
  }
  if (isStopped(root)) {
    return decision ? decisionStop(decision, now) : { kind: 'proposal', waitsFor: null }
  }
  return root.task.blocked?.kind === EDITED_ON_BOARD
    ? { kind: 'edited', waitsFor: null }
    : { kind: 'question', waitsFor: root.labels[ANSWERER_LABEL] ?? null }
}

const AMBER = 'bg-amber-50 text-amber-900'
const RED = 'bg-[#ffebe9] text-[#ae3732]'

const STOPS: Record<Stop['kind'], { label: string; tone: string }> = {
  question: { label: 'Waiting for an answer', tone: AMBER },
  decision: { label: 'Waiting for a decision', tone: AMBER },
  delivery: { label: 'Resume pending', tone: AMBER },
  proposal: { label: 'New proposal needed', tone: RED },
  edited: { label: 'Text edited', tone: RED },
}

export const stopState = (stop: Stop, waitsForYou = false): { label: string; tone: string } => {
  const { label, tone } = STOPS[stop.kind]
  if (stop.waitsFor === null) {
    return { label, tone }
  }
  return { label: stop.kind === 'decision' && waitsForYou ? 'You decide' : `${label} from @${stop.waitsFor}`, tone }
}

export const QUESTION_TEXT = {
  title: 'Ask a question',
  label: 'What do you need to know?',
  hint: 'The question goes to the inbox of the person who must answer. The task stays paused until they reply.',
}

export const ANSWER_TEXT = { title: 'Reply and unblock', label: 'Reply in the conversation' }
