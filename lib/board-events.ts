import 'server-only'
import type { BoardEventView } from '@vercel/board'
import { wakeAuthorizedDev } from '@/lib/dev-agent/app'
import { publishBoardEvent, type Publish } from '@/lib/mcp/events/queue'

export async function handleBoardEvent(event: BoardEventView, publish?: Publish) {
  const results = await Promise.allSettled([wakeAuthorizedDev(event), publishBoardEvent(event, publish)])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}
