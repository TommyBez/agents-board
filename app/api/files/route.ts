import { sameAsMissing, memberRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, readableThread } from '@/lib/board/threads'
import { channelAccess, channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export const GET = memberRoute(async ({ member, query }) => {
  const id = query.get('message') ?? ''
  const attachmentId = query.get('file')
  const missing = () => sameAsMissing('File non disponibile')
  const access = await channelAccess(pool, member.userId)
  const root = (await readableThread(id, access, { limit: 1 }))?.message
  if (!root || !attachmentId) throw missing()
  const board = scopedBoard(access, member.handle)
  const message = await findMessage(board, root, id)
  const file = message?.attachments.find((entry) => entry.id === attachmentId)
  if (!message || message.deleted || !file) throw missing()
  const response = await board.download(file.id)
  if (!response.ok || !isReadable(await channelVisibility(pool, root.channel, member.userId))) {
    await response.body?.cancel()
    throw missing()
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
})
