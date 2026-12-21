import 'server-only'
import type { BoardEventView } from '@vercel/board'

import { wakeAuthorizedDev } from '@/lib/dev-agent/app'
import { publishBoardEvent } from '@/lib/mcp/events/queue'

export const handleBoardEvent = async (event: BoardEventView) => {
  const results = await Promise.allSettled([wakeAuthorizedDev(event), publishBoardEvent(event)])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }
}
