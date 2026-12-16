import { cursorParam, isStalePage, memberRoute, requestChannels, sameAsMissing } from '@/lib/api-route'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards, scopedBoard } from '@/lib/board/scope'
import type { ActivityPage } from '@/lib/workspace'

export const maxDuration = 30

export const GET = memberRoute(async ({ request, member, query }): Promise<ActivityPage | Response> => {
  const after = cursorParam(query, 'after')
  const { access, space } = await requestChannels(member, query)
  const boards = space ? [scopedBoard(access, member.handle, false, space.path)] : readBoards(access, member.handle)
  try {
    const positions = readPositions(boards.length, after)
    const wait = !after ? 0 : boards.length === 1 ? 20 : 2
    const pages = await Promise.all(
      boards.map((board, i) => board.poll({ after: positions[i] || undefined, channel: space?.path, wait }, request.signal)),
    )
    if (space && !(await access.recheck()).canRead(space.path)) throw sameAsMissing()
    return { cursor: nextPosition(pages.map((page) => page.cursor)), changed: !after || pages.some((page) => page.events.length > 0) }
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 204 })
    if (after && isStalePage(error)) return { cursor: null, changed: true }
    throw error
  }
}, true)
