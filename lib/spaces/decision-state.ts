export const OPEN_DECISIONS = ['preparing', 'waiting', 'answered'] as const
export const CLOSED_DECISIONS = ['revision', 'resumed', 'superseded'] as const
export type DecisionStatus = (typeof OPEN_DECISIONS | typeof CLOSED_DECISIONS)[number]
export type DecisionPhase = DecisionStatus | 'expired' | 'unassigned'

export const isOpenDecision = (status: DecisionStatus): boolean => OPEN_DECISIONS.some((open) => open === status)

export const decisionPhase = (record: { status: DecisionStatus; expiresAt: Date; handle: string | null }): DecisionPhase => {
  if (record.status !== 'waiting') {
    return record.status
  }
  if (record.expiresAt <= new Date()) {
    return 'expired'
  }
  return record.handle === null ? 'unassigned' : 'waiting'
}

export const CHOICES = {
  accept: { option: 'Confermo la proposta', posted: 'Confermo la proposta', outcome: 'Confermata', detail: 'Nota (facoltativa)' },
  limit: { option: 'Procedi con limiti', posted: 'Procedi solo entro questi limiti', outcome: 'Con limiti', detail: 'Quali limiti?' },
  revise: { option: 'Chiedi modifiche', posted: 'Chiedo modifiche', outcome: 'Modifiche richieste', detail: 'Cosa va cambiato?' },
}

export type Choice = keyof typeof CHOICES

export const isChoice = (value: string): value is Choice => Object.hasOwn(CHOICES, value)
