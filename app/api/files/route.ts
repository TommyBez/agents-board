import { memberRoute, sameAsMissing } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, rootContaining } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'

export const GET = memberRoute(async ({ member, query }) => {
  const id = query.get('message') ?? ''
  const attachmentId = query.get('file')
  const access = await channelAccess(db, member.userId, {})
  const root = await rootContaining(id, access)
  if (!root || attachmentId === null) {
    throw sameAsMissing()
  }
  const board = scopedBoard(access, member.handle, false, root.channel)
  const message = await findMessage(board, root, id)
  const file = message?.attachments.find((entry) => entry.id === attachmentId)
  if (!message || message.deleted || !file) {
    throw sameAsMissing()
  }
  const response = await board.download(file.id)
  const live = response.ok ? await access.recheck() : null
  if (live?.canRead(root.channel) !== true) {
    await response.body?.cancel()
    throw sameAsMissing()
  }
  const safeName = Array.from(file.name, (character) =>
    character < ' ' || character === '/' || character === '\\' ? '_' : character
  ).join('')
  const name = encodeURIComponent(safeName).replaceAll("'", '%27')
  return new Response(response.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${name}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
})
