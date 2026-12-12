import { cursorParam, isStalePage, memberRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import type { ActivityPage } from '@/lib/workspace'

export const maxDuration = 30

// A single long poll per visible tab. All content is fetched separately with current
// permissions: even a session lost during this wait receives no channel names or messages.
export const GET = memberRoute(async ({ request, member, query }): Promise<ActivityPage | Response> => {
  const after = cursorParam(query, 'after')
  const board = scopedBoard(await channelAccess(pool, member.userId), member.handle)
  try {
    const page = await board.poll({ after, wait: after ? 20 : 0 }, request.signal)
    return { cursor: page.cursor, changed: !after || page.events.length > 0 }
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 204 })
    if (after && isStalePage(error)) return { cursor: null, changed: true }
    throw error
  }
})
