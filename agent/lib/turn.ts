import type { Delivery } from 'eve/sessions'
import { settle, type Settlement } from './claims'
import type { Turn } from './identity'
import { stopThinking } from './thinking'

export function diagnosticId(id: string): string {
  return `dev-${id.slice(0, 8)}`
}

type Outcome = 'paused' | 'completed' | 'failed' | 'cancelled'

function leftover(outcome: Outcome, diagnostic: string): Settlement {
  switch (outcome) {
    case 'paused':
      return { action: 'block', kind: 'awaiting_approval', text: "In attesa dell'approvazione dell'amministratore nel thread." }
    case 'completed':
      return { action: 'block', kind: 'needs_input', text: 'Dev si è fermato senza chiudere il task: rispondi nel thread per farlo continuare.' }
    case 'failed':
    case 'cancelled':
      return { action: 'fail', text: `Dev non è riuscito a finire il lavoro. Codice diagnostico: ${diagnostic}.` }
  }
}

export async function finishTurn(turn: Turn, outcome: Outcome): Promise<void> {
  await stopThinking(turn.dispatch)
  const diagnostic = diagnosticId(turn.dispatch.id)
  const settlement = leftover(outcome, diagnostic)
  try {
    if (await settle(turn, settlement) && settlement.action === 'fail') {
      console.error(`[dev-agent] ${diagnostic} turn ${outcome} in thread ${turn.thread}: task failed`)
    }
  } catch (error) {
    console.error(`[dev-agent] ${diagnostic} could not settle the task:`, error instanceof Error ? error.message : error)
  }
}

// A session can fail before Eve runs any hooks. A successful delivery can be a steering message
// or an approval pause, so only the hook decides how to settle a successful turn.
export async function observeDelivery(delivery: Delivery, turn: Turn): Promise<void> {
  let failure: string
  try {
    const result = await delivery.result()
    if (result.status !== 'failed') return stopThinking(turn.dispatch)
    failure = result.error.message
  } catch (error) {
    // Losing the observation stream does not cancel accepted work. The hook still owns the turn.
    console.warn(`[dev-agent] ${diagnosticId(turn.dispatch.id)} delivery result unavailable:`, error instanceof Error ? error.message : error)
    return
  }
  console.error(`[dev-agent] ${diagnosticId(turn.dispatch.id)} session failed in thread ${turn.thread}: ${failure.slice(0, 500)}`)
  await finishTurn(turn, 'failed')
}
