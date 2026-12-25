import type { SessionAuthContext } from 'eve/context'
import { z } from 'zod'

import { MAX_TASK_RESULT } from '../../lib/board/limits'
import { settle } from './claims'
import type { Settlement } from './claims'
import { ADMIN_ONLY, authorizedTurn } from './session'

export const taskAnswer = z.string().trim().min(1).max(MAX_TASK_RESULT)

export const settleTask = async (caller: SessionAuthContext | null, settlement: Settlement) => {
  const turn = authorizedTurn(caller)
  if (!turn) {
    throw new Error(ADMIN_ONLY)
  }
  return (await settle(turn, settlement)) ? { ok: true } : { ok: false, error: 'Questo thread non ha un task preso da te.' }
}
