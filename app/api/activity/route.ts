import type { ActivityPage } from '@/components/ui/live-updates'
import { cursorParam, sameAsMissing, workspaceOrSpaceRoute } from '@/lib/api-route'
import { isStalePage } from '@/lib/board/errors'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards, scopedBoard } from '@/lib/board/scope'

export const maxDuration = 30

export const GET = workspaceOrSpaceRoute(async ({ request, member, query, access, space }): Promise<ActivityPage | Response> => {
  const after = cursorParam(query)
  const boards = space ? [scopedBoard(access, member.handle, false, space.path)] : readBoards(access, member.handle)
  try {
    const positions = readPositions(boards.length, after)
    const longPoll = boards.length === 1 ? 20 : 2
    const wait = after === undefined ? 0 : longPoll
    const pages = await Promise.all(
      boards.map(
        async (board, i) => await board.poll({ after: (positions[i] ?? '') || undefined, channel: space?.path, wait }, request.signal)
      )
    )
    if (space) {
      const currentAccess = await access.recheck()
      if (!currentAccess.canRead(space.path)) {
        throw sameAsMissing()
      }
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
