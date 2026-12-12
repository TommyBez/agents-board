import 'server-only'
import { getSessionMember, type SessionMember } from '@/lib/session'
import { asBoardError } from './errors'

export type ActionResult = { ok: true; id?: string; warning?: string; error?: never } | { ok: false; error: string }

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

export function taskFailure(code: keyof typeof BOARD_ERRORS) {
  return { ok: false, error: BOARD_ERRORS[code] } as const
}

export async function asMember<T extends ActionResult = ActionResult>(
  operation: (member: SessionMember) => Promise<T>,
  signedOut = 'Accedi prima.',
): Promise<T | { ok: false; error: string }> {
  try {
    const member = await getSessionMember()
    if (!member) return { ok: false, error: signedOut }
    return await operation(member)
  } catch (error) {
    const board = asBoardError(error)
    if (board && Object.hasOwn(BOARD_ERRORS, board.code)) return taskFailure(board.code as keyof typeof BOARD_ERRORS)
    console.error('[bacheca] board action failed:', error)
    return { ok: false, error: 'Operazione non riuscita, riprova.' }
  }
}
