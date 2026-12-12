import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { getSessionUser, isMember, type SessionMember } from '@/lib/session'

export function boardJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function apiMember(): Promise<SessionMember | Response> {
  const user = await getSessionUser()
  if (!user) return boardJson({ error: 'Non autenticato' }, 401)
  return isMember(user) ? user : boardJson({ error: 'Completa il profilo' }, 403)
}

export function channelRoute(load: (channel: string, member: SessionMember, params: URLSearchParams) => Promise<unknown>) {
  return async (request: Request, { params }: { params: Promise<{ channel: string }> }) => {
    const member = await apiMember()
    if (member instanceof Response) return member
    const { channel } = await params
    if (!CHANNEL_PATTERN.test(channel)) return boardJson({ error: 'invalid channel' }, 400)
    if (!isReadable(await channelVisibility(pool, channel, member.userId))) return boardJson({ error: 'not found' }, 404)
    const query = new URL(request.url).searchParams
    if ((query.get('before')?.length ?? 0) > 2048) return boardJson({ error: 'invalid cursor' }, 400)
    return boardJson(await load(channel, member, query))
  }
}
