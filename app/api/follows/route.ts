import { apiMember, boardJson } from '@/app/api/board-response'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { followsThread } from '@/lib/inbox/board'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'

export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const { board, canRead } = await scopedBoard(member.userId, member.handle)
  const id = new URL(request.url).searchParams.get('thread')
  if (id !== null) {
    const root = id && id.length <= 128 ? await readableRoot(id, member.userId) : null
    if (!root || !canRead(root.channel)) return boardJson({ error: 'Conversazione non disponibile.' }, 404)
    return boardJson(await followsThread(board, root, request.signal))
  }
  // Board returns every followed channel on the first page, followed by threads.
  const { follows } = await board.inbox.follows()
  return boardJson(
    follows.flatMap((item) => (item.channel && CHANNEL_PATTERN.test(item.channel) && canRead(item.channel) ? [item.channel] : [])),
  )
}
