import type { Delivery } from 'eve/sessions'

import { failureMessage } from '../../lib/db/failure'
import { AWAITING_APPROVAL } from '../../lib/tasks/state'
import { settle } from './claims'
import type { Settlement } from './claims'
import type { Turn } from './session'
import { stopThinking } from './thinking'

export const diagnosticId = (id: string): string => `dev-${id.slice(0, 8)}`

type Outcome = 'paused' | 'completed' | 'failed' | 'cancelled'

const failed = (diagnostic: string): Settlement => ({
  action: 'fail',
  text: `Dev non è riuscito a finire il lavoro. Codice diagnostico: ${diagnostic}.`,
})

const LEFTOVER: Record<Outcome, (diagnostic: string) => Settlement> = {
  paused: () => ({ action: 'block', kind: AWAITING_APPROVAL, text: "In attesa dell'approvazione dell'amministratore nel thread." }),
  completed: () => ({
    action: 'block',
    kind: 'needs_input',
    text: 'Dev si è fermato senza chiudere il task: rispondi nel thread per farlo continuare.',
  }),
  failed,
  cancelled: failed,
}

export const finishTurn = async (turn: Turn, outcome: Outcome): Promise<void> => {
  await stopThinking(turn.dispatch)
  const diagnostic = diagnosticId(turn.dispatch.id)
  const settlement = LEFTOVER[outcome](diagnostic)
  try {
    if ((await settle(turn, settlement)) && settlement.action === 'fail') {
      console.error(`[dev-agent] ${diagnostic} turn ${outcome} in thread ${turn.thread}: task failed`)
    }
  } catch (error) {
    console.error(`[dev-agent] ${diagnostic} could not settle the task:`, failureMessage(error))
  }
}

export const observeDelivery = async (delivery: Delivery, turn: Turn): Promise<void> => {
  let result: Awaited<ReturnType<Delivery['result']>>
  try {
    result = await delivery.result()
  } catch (error) {
    console.warn(`[dev-agent] ${diagnosticId(turn.dispatch.id)} delivery result unavailable:`, failureMessage(error))
    return
  }
  if (result.status !== 'failed') {
    await stopThinking(turn.dispatch)
    return
  }
  console.error(
    `[dev-agent] ${diagnosticId(turn.dispatch.id)} session failed in thread ${turn.thread}: ${result.error.message.slice(0, 500)}`
  )
  await finishTurn(turn, 'failed')
}
