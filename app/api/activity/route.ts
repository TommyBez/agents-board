import { cursorParam, isStalePage, memberRoute, requestChannels, sameAsMissing } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import type { ActivityPage } from '@/lib/workspace'

export const maxDuration = 30

export const GET = memberRoute(async ({ request, member, query }): Promise<ActivityPage | Response> => {
  const after = cursorParam(query, 'after')
  const { access, space } = await requestChannels(member, query)
  const board = scopedBoard(access, member.handle, false, space?.path)
  try {
    const page = await board.poll({ after, channel: space?.path, wait: after ? 20 : 0 }, request.signal)
    if (space && !(await access.recheck()).canRead(space.path)) throw sameAsMissing()
    return { cursor: page.cursor, changed: !after || page.events.length > 0 }
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 204 })
    if (after && isStalePage(error)) return { cursor: null, changed: true }
    throw error
  }
}, true)
