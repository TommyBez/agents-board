import { z } from 'zod'
import { MAX_TASK_RESULT } from '../../lib/board/limits'
import { settle, type Settlement } from './claims'
import { admittedTurn, type CallerLike } from './session'

export const taskAnswer = z.string().trim().min(1).max(MAX_TASK_RESULT)

export async function settleTask(caller: CallerLike | null, settlement: Settlement) {
  return (await settle(admittedTurn(caller), settlement)) ? { ok: true } : { ok: false, error: 'Questo thread non ha un task preso da te.' }
}
