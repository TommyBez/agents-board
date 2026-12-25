import 'server-only'
import type { Board } from '@vercel/board'
import { z } from 'zod'

import { SYSTEM_HANDLE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { BOARD_PATH } from '@/lib/board/watch'
import { queuesAvailable } from '@/lib/queue'

const registrationSchema = z.object({
  path: z.literal(BOARD_PATH),
  watch: z.object({ [SYSTEM_HANDLE]: z.object({ tail: z.literal('') }) }),
})

export const eventsEnabled = () => queuesAvailable() && boardDeployment().watchers

export const eventsAvailable = async (board: Pick<Board, 'fetch' | 'me'> = team) => {
  if (!eventsEnabled()) {
    return false
  }
  try {
    if (!boardDeployment().hosted) {
      await board.me()
      return true
    }
    const response = await board.fetch(new Request(`https://board.invalid${BOARD_PATH}/watchers`, { method: 'POST' }))
    return response.ok && registrationSchema.safeParse(await response.json()).success
  } catch (error) {
    console.error('[t-board] board watcher not registered:', error)
    return false
  }
}
