export type DecisionStatus = 'preparing' | 'waiting' | 'revision' | 'answered' | 'resumed' | 'superseded'
export type DecisionPhase = DecisionStatus | 'expired' | 'unassigned'
export type Choice = 'accept' | 'limit' | 'revise'

export const OPEN_DECISIONS = ['preparing', 'waiting', 'answered'] as const satisfies readonly DecisionStatus[]

export const CLOSED_DECISIONS = ['revision', 'resumed', 'superseded'] as const satisfies readonly DecisionStatus[]

export const isOpenDecision = (status: DecisionStatus): boolean => OPEN_DECISIONS.some((open) => open === status)

export interface DecisionRecord {
  status: DecisionStatus
  expiresAt: Date
  handle: string | null
}

export const decisionPhase = (record: DecisionRecord, now = new Date()): DecisionPhase => {
  if (record.status !== 'waiting') {
    return record.status
  }
  if (record.expiresAt <= now) {
    return 'expired'
  }
  return record.handle === null ? 'unassigned' : 'waiting'
}

export const CHOICES: Record<Choice, { option: string; posted: string; outcome: string; detail: string }> = {
  accept: { option: 'Confermo la proposta', posted: 'Confermo la proposta', outcome: 'Confermata', detail: 'Nota (facoltativa)' },
  limit: { option: 'Procedi con limiti', posted: 'Procedi solo entro questi limiti', outcome: 'Con limiti', detail: 'Quali limiti?' },
  revise: { option: 'Chiedi modifiche', posted: 'Chiedo modifiche', outcome: 'Modifiche richieste', detail: 'Cosa va cambiato?' },
}

export const isChoice = (value: string): value is Choice => Object.hasOwn(CHOICES, value)

export const decisionOutcome = ({ choice, status }: { choice: Choice | null; status: DecisionStatus }): string => {
  if (choice) {
    return CHOICES[choice].outcome
  }
  return status === 'superseded' ? 'Superata' : 'In attesa'
}
