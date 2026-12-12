import { apiMember, boardJson } from '@/app/api/board-response'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, readableRoot } from '@/lib/board/threads'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const params = new URL(request.url).searchParams
  const id = params.get('message') ?? ''
  const attachmentId = params.get('file')
  const missing = () => boardJson({ error: 'File non disponibile' }, 404)
  const root = await readableRoot(id, member.userId)
  if (!root || !attachmentId) return missing()
  const { board, canRead } = await scopedBoard(member.userId, member.handle)
  if (!canRead(root.channel)) return missing()
  const message = await findMessage(board, root, id)
  const file = message?.attachments.find((entry) => entry.id === attachmentId)
  if (!message || message.deleted || !file) return missing()
  const response = await board.download(file.id)
  if (!response.ok || !isReadable(await channelVisibility(pool, root.channel, member.userId))) {
    await response.body?.cancel()
    return missing()
  }
  const name = encodeURIComponent(file.name.replace(/[\\/\u0000-\u001f]/g, '_')).replace(/'/g, '%27')
  return new Response(response.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${name}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
