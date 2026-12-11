import { apiMember, boardJson } from '@/app/api/board-response'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listMentionable } from '@/lib/people'

export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const path = new URL(request.url).searchParams.get('channel')
  if (!path) return boardJson(await listMentionable(member))
  if (!CHANNEL_PATTERN.test(path)) return boardJson({ error: 'Canale non valido' }, 400)
  const channel = await readableChannel(pool, path, member.userId)
  if (!channel) return boardJson({ error: 'Canale non trovato' }, 404)
  return boardJson(await listMentionable(member, channel))
}
