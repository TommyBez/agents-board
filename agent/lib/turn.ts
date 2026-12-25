import { failureMessage } from '../../lib/db/failure'
import { AWAITING_APPROVAL } from '../../lib/tasks/state'
import { hideActivity } from './activity'
import { settle } from './claims'
import type { Turn } from './session'

export const diagnosticId = (id: string): string => `dev-${id.slice(0, 8)}`

const HOLDS = {
  paused: { kind: AWAITING_APPROVAL, reason: "In attesa dell'approvazione dell'amministratore nel thread." },
  completed: { kind: 'needs_input', reason: 'Dev si è fermato senza chiudere il task: rispondi nel thread per farlo continuare.' },
  failed: null,
  cancelled: null,
}

export const finishTurn = async (turn: Turn, outcome: keyof typeof HOLDS): Promise<void> => {
  await hideActivity(turn)
  const diagnostic = diagnosticId(turn.dispatch)
  const hold = HOLDS[outcome]
  try {
    const settled = await settle(turn, async (task) =>
      hold
        ? await task.block(hold.reason, { kind: hold.kind })
        : await task.fail(`Dev non è riuscito a finire il lavoro. Codice diagnostico: ${diagnostic}.`)
    )
    if (settled && !hold) {
      console.error(`[dev-agent] ${diagnostic} turn ${outcome} in thread ${turn.thread}: task failed`)
    }
  } catch (error) {
    console.error(`[dev-agent] ${diagnostic} could not settle the task:`, failureMessage(error))
  }
}
