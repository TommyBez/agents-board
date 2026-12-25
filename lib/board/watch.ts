import 'server-only'
import type { Watcher } from '@vercel/board'

import { SYSTEM_HANDLE } from '@/lib/agents'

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
