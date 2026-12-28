import { decisionPhase } from './decision-state'
import type { DecisionRecord } from './decision-state'
import { isStopped } from './permissions'
import type { TaskRoot } from './permissions'

export const ANSWERER_LABEL = 'attende'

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
  question: { label: 'Attende risposta', tone: AMBER },
  decision: { label: 'Attende decisione', tone: AMBER },
  delivery: { label: 'Ripresa in attesa', tone: AMBER },
  proposal: { label: 'Serve una nuova proposta', tone: RED },
  edited: { label: 'Testo modificato', tone: RED },
}

export const stopState = (stop: Stop, waitsForYou = false): { label: string; tone: string } => {
  const { label, tone } = STOPS[stop.kind]
  if (stop.waitsFor === null) {
    return { label, tone }
  }
  return { label: stop.kind === 'decision' && waitsForYou ? 'Decidi tu' : `${label} da @${stop.waitsFor}`, tone }
}

export const QUESTION_TEXT = {
  title: 'Fai una domanda',
  label: 'Che cosa ti serve sapere?',
  hint: 'La domanda arriva in posta a chi deve rispondere. Il task si ferma fino alla risposta.',
}

export const ANSWER_TEXT = { title: 'Rispondi e sblocca', label: 'Risposta nella conversazione' }
