export type DecisionStatus = 'preparing' | 'waiting' | 'revision' | 'answered' | 'resumed' | 'superseded' | 'withdrawn'
export type DecisionPhase = DecisionStatus | 'expired'
export type Choice = 'accept' | 'limit' | 'revise'

export const OPEN_DECISIONS = ['preparing', 'waiting', 'answered'] as const satisfies readonly DecisionStatus[]

export const CLOSED_DECISIONS = ['revision', 'resumed', 'superseded', 'withdrawn'] as const satisfies readonly DecisionStatus[]

export const isOpenDecision = (phase: DecisionPhase): boolean => OPEN_DECISIONS.some((open) => open === phase)

export interface DecisionRecord {
  status: DecisionStatus
  expiresAt: Date
}

export const decisionPhase = ({ status, expiresAt }: DecisionRecord, now = new Date()): DecisionPhase =>
  status === 'waiting' && expiresAt <= now ? 'expired' : status

export const CHOICES: Record<Choice, { option: string; posted: string; outcome: string; detail: string }> = {
  accept: { option: 'Confermo la proposta', posted: 'Confermo la proposta', outcome: 'Confermata', detail: 'Nota (facoltativa)' },
  limit: { option: 'Procedi con limiti', posted: 'Procedi solo entro questi limiti', outcome: 'Con limiti', detail: 'Quali limiti?' },
  revise: { option: 'Chiedi modifiche', posted: 'Chiedo modifiche', outcome: 'Modifiche richieste', detail: 'Cosa va cambiato?' },
}

export const askTitle = (stopped: boolean): string => (stopped ? 'Presenta un’altra versione' : 'Chiedi una decisione')

export const isChoice = (value: string): value is Choice => Object.hasOwn(CHOICES, value)

export const decisionOutcome = ({ choice, status }: { choice: Choice | null; status: DecisionStatus }): string => {
  if (status === 'withdrawn') {
    return 'Ritirata'
  }
  if (choice) {
    return CHOICES[choice].outcome
  }
  return status === 'superseded' ? 'Superata' : 'In attesa'
}
