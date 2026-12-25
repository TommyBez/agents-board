import { asBoardError } from './board/errors'
import { MAX_TASK_TEXT } from './board/limits'
import { MentionError } from './mentions'
import { MAX_DECISION_TEXT } from './spaces/model'
import { UserError } from './user-error'

const BOARD_ERRORS = {
  invalid_needs: 'Dipendenza non valida. Controlla il canale e verifica che non si crei un ciclo.',
  batch_too_large: 'Piano troppo grande. Nessun task creato.',
  duplicate_id: 'Questa richiesta è già stata usata. Verifica prima di riprovare.',
  task_assigned: 'Il task è riservato a un’altra persona o agente.',
  claim_lost: 'La presa in carico è scaduta. Riapri il task per proseguire.',
  label_conflict: 'Qualcuno ha cambiato il task. Rileggilo prima di salvare.',
  revision_conflict: 'Il messaggio è stato modificato. Rileggilo prima di salvare.',
  not_in_inbox: 'La conversazione non è più nella tua posta.',
  already_a_task: 'Questa conversazione è già un task.',
  rate_limited: 'Troppe richieste. Riprova tra poco.',
  task_claimed: 'Qualcuno ci sta già lavorando.',
  task_waiting: 'Questo task aspetta ancora altri task.',
  task_finished: 'Il task è già chiuso.',
  task_blocked: 'Il task è bloccato.',
}

export const STALE_TASK = 'Il task è cambiato. Controlla chi lo ha in carico e riprova.'

export const REFUSALS = {
  not_found: 'Task non trovato.',
  not_a_task: 'Task non trovato.',
  not_a_root: 'Task non trovato.',
  channel_unavailable: 'Canale non disponibile.',
  already_a_task: BOARD_ERRORS.already_a_task,
  dev_admin_only: "Solo l'amministratore può gestire i task di Dev.",
  dev_needs_admin: 'Dev può lavorare solo sui task che hai creato tu.',
  dev_assigned: STALE_TASK,
  task_assigned: BOARD_ERRORS.task_assigned,
  claim_assigned: BOARD_ERRORS.task_assigned,
  assignee_changed: 'Il responsabile è cambiato. Riapri il task prima di assegnarlo.',
  invalid_assignee: 'Assegnatario non disponibile in questo canale.',
  task_not_owned: STALE_TASK,
  task_claimed: BOARD_ERRORS.task_claimed,
  task_waiting: BOARD_ERRORS.task_waiting,
  task_blocked: BOARD_ERRORS.task_blocked,
  task_finished: BOARD_ERRORS.task_finished,
  task_not_failed: 'Si possono riaprire solo i task falliti.',
  invalid_needs: BOARD_ERRORS.invalid_needs,
  need_is_reply: BOARD_ERRORS.invalid_needs,
  need_in_other_channel: BOARD_ERRORS.invalid_needs,
  duplicate_key: 'Due attività hanno lo stesso identificativo.',
  stale_epoch: STALE_TASK,
  claim_not_held: STALE_TASK,
  answer_stale: STALE_TASK,
  not_blocked: STALE_TASK,
  owner_unavailable: 'Il responsabile non è più disponibile in questo canale.',
  invalid_field: 'Controlla priorità, progetto e scadenza.',
  fields_changed: BOARD_ERRORS.label_conflict,
  decision_stale: 'La decisione è cambiata o è scaduta. Rileggi l’incarico e verifica la versione corrente.',
  request_not_held: 'Prima prendi in carico la richiesta.',
  question_invalid: `Indica la domanda e la conseguenza in un massimo di ${MAX_DECISION_TEXT} caratteri ciascuna.`,
  assignment_too_long: `Riduci obiettivo e risultato atteso. L’incarico completo deve stare entro ${MAX_TASK_TEXT.toLocaleString('it', { useGrouping: 'always' })} caratteri.`,
}

export type RefusalCode = keyof typeof REFUSALS

export class RefusalError extends Error {
  readonly code: RefusalCode
  readonly subject?: string

  constructor(code: RefusalCode, subject?: string) {
    super(subject === undefined ? code : `${code}: ${subject}`)
    this.name = 'RefusalError'
    this.code = code
    this.subject = subject
  }
}

export const ensure: (condition: boolean | object | null | undefined, code: RefusalCode, subject?: string) => asserts condition = (
  condition,
  code,
  subject
) => {
  if (condition === false || condition === null || condition === undefined) {
    throw new RefusalError(code, subject)
  }
}

const isKnownBoardCode = (code: string): code is keyof typeof BOARD_ERRORS => Object.hasOwn(BOARD_ERRORS, code)

export type Wording = Partial<Record<RefusalCode | 'otherwise', string>>

export const failureWording = (error: unknown, wording: Wording = {}): string | null => {
  if (error instanceof UserError) {
    return error.message
  }
  if (error instanceof MentionError) {
    return 'Una menzione non è valida in questo spazio.'
  }
  if (error instanceof RefusalError) {
    return wording[error.code] ?? REFUSALS[error.code]
  }
  const board = asBoardError(error)
  return board && isKnownBoardCode(board.code) ? BOARD_ERRORS[board.code] : null
}
