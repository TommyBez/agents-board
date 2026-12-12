import { apiMember, boardJson } from '@/app/api/board-response'
import { asBoardError } from '@/lib/board/errors'
import { scopedBoard } from '@/lib/board/scope'

export const maxDuration = 30

// A single long poll per visible tab. All content is fetched separately with current
// permissions: even a session lost during this wait receives no channel names or messages.
export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const after = new URL(request.url).searchParams.get('after') || undefined
  if (after && after.length > 512) return boardJson({ error: 'Cursore non valido' }, 400)
  const { board } = await scopedBoard(member.userId, member.handle)
  try {
    const page = await board.poll({ after, wait: after ? 20 : 0 }, request.signal)
    return boardJson({ cursor: page.cursor, changed: !after || page.events.length > 0 })
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 204 })
    if (after && ['invalid_cursor', 'invalid_after', 'cursor_expired'].includes(asBoardError(error)?.code ?? '')) {
      return boardJson({ cursor: null, changed: true })
    }
    throw error
  }
}
