import { z } from 'zod'

import { MAX_TASK_RESULT } from '../../lib/board/limits'
import { settle } from './claims'
import type { Settlement } from './claims'
import { admittedTurn } from './session'
import type { CallerLike } from './session'

export const taskAnswer = z.string().trim().min(1).max(MAX_TASK_RESULT)

export const NOT_YOURS = { ok: false, error: 'Questo thread non ha un task preso da te.' } as const

export const settleTask = async (caller: CallerLike | null, settlement: Settlement) =>
  (await settle(admittedTurn(caller), settlement)) ? { ok: true } : NOT_YOURS
