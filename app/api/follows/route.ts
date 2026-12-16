import { memberRoute } from '@/lib/api-route'
import { readBoards } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export const GET = memberRoute(async ({ member }): Promise<string[]> => {
  const access = await channelAccess(pool, member.userId)
  const pages = await Promise.all(readBoards(access, member.handle).map((board) => board.inbox.follows()))
  const live = await access.recheck()
  return pages.flatMap(({ follows }) => follows.flatMap((item) => (item.channel && live.canRead(item.channel) ? [item.channel] : [])))
})
