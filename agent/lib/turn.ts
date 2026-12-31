import { failureMessage } from '../../lib/db/failure'
import { hideActivity } from './activity'
import { askQuestion, settle } from './claims'
import type { Turn } from './session'

export const diagnosticId = (id: string): string => `dev-${id.slice(0, 8)}`

type Outcome = 'paused' | 'completed' | 'failed' | 'cancelled'

const LEFT_OPEN = 'I stopped without closing the task: reply here and I’ll continue.'

const stopsWithQuestion = (outcome: Outcome): boolean => outcome === 'paused' || outcome === 'completed'

export const finishTurn = async (turn: Turn, outcome: Outcome): Promise<void> => {
  await hideActivity(turn)
  const diagnostic = diagnosticId(turn.dispatch.id)
  try {
    if (stopsWithQuestion(outcome)) {
      await askQuestion(turn, LEFT_OPEN)
      return
    }
    if (outcome === 'cancelled') {
      await settle(turn, { action: 'release' })
      return
    }
    const text = `Dev could not finish the work. Diagnostic code: ${diagnostic}.`
    if (await settle(turn, { action: 'fail', text })) {
      console.error(`[dev-agent] ${diagnostic} turn failed in thread ${turn.thread}: task failed`)
    }
  } catch (error) {
    console.error(`[dev-agent] ${diagnostic} could not settle the task:`, failureMessage(error))
  }
}
