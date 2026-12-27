import { asBoardError } from './board/errors'
import { MAX_TASK_TEXT } from './board/limits'
import { MentionError } from './mentions'
import { MessageRefusalError } from './messages/refusal'
import { SpaceError } from './spaces/model'
import { MAX_DECISION_TEXT } from './tasks/limits'
import { TaskRefusalError } from './tasks/outcomes'
import type { TaskRefusalCode } from './tasks/outcomes'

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

export const TASK_REFUSALS: Record<TaskRefusalCode, string> = {
  not_found: 'Task non trovato.',
  not_a_task: 'Task non trovato.',
  not_a_root: 'Task non trovato.',
  channel_unavailable: 'Canale non disponibile.',
  already_a_task: BOARD_ERRORS.already_a_task,
  dev_takes_no_work: 'Non puoi dare lavoro a Dev in questo spazio.',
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
  owner_unavailable: 'Nessuno può rispondere in questo canale. Aggiungi chi ha creato il task o il gestore.',
  invalid_field: 'Controlla priorità, progetto e scadenza.',
  fields_changed: BOARD_ERRORS.label_conflict,
  decision_pending: 'Il task aspetta una decisione formale: può rispondere solo il referente. Chi l’ha chiesta o il gestore può ritirarla.',
  proposal_frozen: 'La proposta è in valutazione: il task non si può modificare fino alla risposta o al ritiro.',
  decision_stale: 'La decisione è cambiata o è scaduta. Rileggi il task e controlla la versione corrente.',
  decision_contact_missing: 'Questa parte non ha ancora un referente. Puoi fare una domanda.',
  decision_contact_outside: 'Il referente non legge questo canale. Puoi fare una domanda.',
  decision_own_side: 'Non puoi chiedere una decisione a te stesso.',
  question_invalid: `Indica la domanda e la conseguenza in un massimo di ${MAX_DECISION_TEXT} caratteri ciascuna.`,
  assignment_too_long: `Riduci obiettivo e risultato atteso. Il task completo deve stare entro ${MAX_TASK_TEXT.toLocaleString('it', { useGrouping: 'always' })} caratteri.`,
}

const isKnownBoardCode = (code: string): code is keyof typeof BOARD_ERRORS => Object.hasOwn(BOARD_ERRORS, code)

export const failureWording = (error: unknown): string | null => {
  if (error instanceof MessageRefusalError || error instanceof SpaceError) {
    return error.message
  }
  if (error instanceof MentionError) {
    return 'Destinatario non disponibile in questo canale.'
  }
  if (error instanceof TaskRefusalError) {
    return TASK_REFUSALS[error.code]
  }
  const board = asBoardError(error)
  return board && isKnownBoardCode(board.code) ? BOARD_ERRORS[board.code] : null
}
