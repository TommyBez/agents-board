import { z } from 'zod'
import { MAX_TASK_RESULT } from '../../lib/board/limits'
import { settle, type Settlement } from './claims'
import type { CallerLike } from './identity'
import { requireAdminThread } from './tool-guard'

export const taskAnswer = z.string().trim().min(1).max(MAX_TASK_RESULT)

export async function settleTask(caller: CallerLike | null, settlement: Settlement) {
  const turn = await requireAdminThread(caller)
  return (await settle(turn, settlement)) ? { ok: true } : { ok: false, error: 'Questo thread non ha un task preso da te.' }
}
