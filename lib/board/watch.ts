import 'server-only'
import type { Board, Watcher } from '@vercel/board'
import { z } from 'zod'

import { SYSTEM_HANDLE } from '@/lib/agents'

import { boardDeployment } from './connection'

export const BOARD_PATH = '/api/board'

export const boardWatchers = {
  [SYSTEM_HANDLE]: {
    tail: '',
    async run({ event }) {
      const { wakeAuthorizedDev } = await import('@/lib/dev-agent/app')
      const { publishBoardEvent } = await import('@/lib/mcp/events/queue')
      const results = await Promise.allSettled([wakeAuthorizedDev(event), publishBoardEvent(event)])
      const failed = results.find((result) => result.status === 'rejected')
      if (failed) {
        throw failed.reason
      }
    },
  },
} satisfies Record<string, Watcher>

const registrationSchema = z.object({
  path: z.literal(BOARD_PATH),
  watch: z.object({ [SYSTEM_HANDLE]: z.object({ tail: z.literal('') }) }),
})

export const registerWatcher = async (board: Pick<Board, 'fetch' | 'me'>) => {
  if (!boardDeployment().hosted) {
    await board.me()
    return true
  }
  const response = await board.fetch(new Request(`https://board.invalid${BOARD_PATH}/watchers`, { method: 'POST' }))
  return response.ok && registrationSchema.safeParse(await response.json()).success
}
