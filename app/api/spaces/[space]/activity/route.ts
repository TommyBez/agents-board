import { cursorParam, sameAsMissing, spaceRoute } from '@/lib/api-route'
import { isStalePage } from '@/lib/board/errors'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards } from '@/lib/board/scope'
import { homePath } from '@/lib/channels/policy'
import type { ActivityPage } from '@/lib/types'

export const maxDuration = 30

export const GET = spaceRoute(async ({ request, query, session: { member, space, access, preview } }): Promise<ActivityPage | Response> => {
  const inbox = query.get('feed') === 'inbox'
  if (inbox && preview) {
    throw sameAsMissing()
  }
  const after = cursorParam(query)
  const boards = readBoards(access, member.handle)
  try {
    const positions = readPositions(boards.length, after)
    const longPoll = boards.length === 1 ? 20 : 2
    const wait = after === undefined ? 0 : longPoll
    const pages = await Promise.all(
      boards.map(
        async (board, i) => await (inbox ? board.inbox : board).poll({ after: (positions[i] ?? '') || undefined, wait }, request.signal)
      )
    )
    const live = await access.recheck()
    if (!live.canRead(homePath(space.path))) {
      throw sameAsMissing()
    }
    const changed = Boolean(after) && pages.some((page) => page.events.length > 0)
    return { cursor: nextPosition(pages.map((page) => page.cursor)), changed }
  } catch (error) {
    if (request.signal.aborted) {
      return new Response(null, { status: 204 })
    }
    if (after !== undefined && isStalePage(error)) {
      return { cursor: null, changed: true }
    }
    throw error
  }
})
