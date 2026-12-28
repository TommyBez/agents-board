import type { Side } from '../spaces/identity'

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

export interface ContactSide {
  side: Side
  contact: { handle: string } | null
  reads: boolean
}

export type ContactRecovery =
  | { side: Side; kind: 'add-to-channel' | 'ask-team-to-add'; handle: string }
  | { side: Side; kind: 'appoint-in-access' | 'ask-manager-to-appoint' }

export interface RecoveryPermissions {
  canAddToChannel: boolean
  canManageAccess: boolean
}

export const contactRecovery = (
  { side, contact, reads }: ContactSide,
  { canAddToChannel, canManageAccess }: RecoveryPermissions
): ContactRecovery | null => {
  if (contact !== null && reads) {
    return null
  }
  if (contact !== null) {
    return { side, handle: contact.handle, kind: canAddToChannel ? 'add-to-channel' : 'ask-team-to-add' }
  }
  return { side, kind: canManageAccess ? 'appoint-in-access' : 'ask-manager-to-appoint' }
}

export const needsNewProposal = (phase: DecisionPhase): boolean =>
  phase === 'revision' || phase === 'expired' || phase === 'superseded' || phase === 'withdrawn'

export type DecisionNextStep =
  | { kind: 'answer' }
  | { kind: 'retry' }
  | { kind: 'new-version'; recovery: ContactRecovery[] }
  | { kind: 'recover'; recovery: ContactRecovery[] }
  | { kind: 'wait'; canRevise: boolean }

export const decisionNextStep = ({
  phase,
  recordSide,
  decides,
  canAsk,
  viewer,
  sides,
  permissions,
}: {
  phase: DecisionPhase
  recordSide: Side
  decides: boolean
  canAsk: boolean
  viewer: string | null
  sides: readonly ContactSide[]
  permissions: RecoveryPermissions
}): DecisionNextStep => {
  if (decides && phase === 'waiting') {
    return { kind: 'answer' }
  }
  if (decides && phase === 'answered') {
    return { kind: 'retry' }
  }
  const others = sides.filter(({ contact }) => contact?.handle !== viewer)
  const askable = others.filter(({ contact, reads }) => contact !== null && reads)
  const unavailable = others.filter(({ contact, reads }) => contact === null || !reads)
  if (needsNewProposal(phase)) {
    const blockingRecovery = unavailable.flatMap((side) => {
      const item = contactRecovery(side, permissions)
      return item ? [item] : []
    })
    const targetRecovery = unavailable
      .filter(({ side }) => side === recordSide)
      .flatMap((side) => {
        const item = contactRecovery(side, permissions)
        return item ? [item] : []
      })
    if (canAsk && askable.length > 0) {
      return { kind: 'new-version', recovery: targetRecovery }
    }
    if (canAsk && blockingRecovery.length > 0) {
      return { kind: 'recover', recovery: blockingRecovery }
    }
    const actionableRecovery = (targetRecovery.length > 0 ? targetRecovery : blockingRecovery).filter(
      ({ kind }) => kind === 'add-to-channel' || kind === 'appoint-in-access'
    )
    if (actionableRecovery.length > 0) {
      return { kind: 'recover', recovery: actionableRecovery }
    }
    return { kind: 'wait', canRevise: false }
  }
  return { kind: 'wait', canRevise: canAsk && askable.length > 0 && phase !== 'answered' }
}

export const decisionHistoryView = <T extends { status: DecisionStatus }>(
  history: readonly T[],
  stopped: boolean
): { card: T | null; past: readonly T[]; title: 'Versioni precedenti' | 'Storico decisioni' } => {
  const current = history.at(0)
  if (!current) {
    return { card: null, past: [], title: 'Storico decisioni' }
  }
  const showCard = stopped || current.status === 'answered'
  return showCard
    ? { card: current, past: history.slice(1), title: 'Versioni precedenti' }
    : { card: null, past: history, title: 'Storico decisioni' }
}
