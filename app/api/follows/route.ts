import { memberRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export const GET = memberRoute(async ({ member }): Promise<string[]> => {
  const access = await channelAccess(pool, member.userId)
  const { follows } = await scopedBoard(access, member.handle).inbox.follows()
  return follows.flatMap((item) => (item.channel && access.canRead(item.channel) ? [item.channel] : []))
})
