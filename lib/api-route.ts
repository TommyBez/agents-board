import 'server-only'
import { asBoardError } from '@/lib/board/errors'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { spaceFor } from '@/lib/spaces/access'
import { channelAccess, readableChannel, type ReadableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser, type SessionMember } from '@/lib/session'

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

class RouteError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function sameAsMissing(message = 'Non disponibile') {
  return new RouteError(404, message)
}

export function invalid(message: string) {
  return new RouteError(400, message)
}

const STALE_PAGE_CODES = new Set(['invalid_cursor', 'invalid_after', 'cursor_expired'])

export function isStalePage(error: unknown) {
  return STALE_PAGE_CODES.has(asBoardError(error)?.code ?? '')
}

export function cursorParam(query: URLSearchParams, name: string): string | undefined {
  const value = query.get(name) || undefined
  if (value && value.length > MAX_CURSOR) throw invalid('Pagina non valida')
  return value
}

export function channelParam(value: string, message = 'Canale non valido'): string {
  if (!CHANNEL_PATTERN.test(value)) throw invalid(message)
  return value
}

interface MemberRequest {
  request: Request
  member: SessionMember
  query: URLSearchParams
}

export function memberRoute<Params = object>(handler: (input: MemberRequest, params: Params) => Promise<unknown>, allowShared = false) {
  return async (request: Request, segment: { params: Promise<Params> }) => {
    const user = await getSessionUser()
    if (!user) return json({ error: 'Non autenticato' }, 401)
    if (!user.onboarded) return json({ error: 'Completa il profilo' }, 403)
    if (!user.internal && !allowShared) return json({ error: 'Non disponibile' }, 404)
    try {
      const result = await handler({ request, member: user, query: new URL(request.url).searchParams }, await segment.params)
      return result instanceof Response ? result : json(result)
    } catch (error) {
      if (error instanceof RouteError) return json({ error: error.message }, error.status)
      if (isStalePage(error)) return json({ error: 'Pagina non disponibile' }, 400)
      throw error
    }
  }
}

export function channelRoute(handler: (channel: ReadableChannel, input: MemberRequest) => Promise<unknown>) {
  return memberRoute<{ channel: string }>(async (input, params) => {
    const channel = await readableChannel(pool, channelParam(params.channel), input.member.userId)
    if (!channel) throw sameAsMissing('Canale non disponibile')
    return handler(channel, input)
  })
}

export async function requestChannels(member: SessionMember, query: URLSearchParams) {
  const path = query.get('space')
  const space = path ? await spaceFor(pool, member.userId, path) : null
  if (path !== null ? !space : !member.internal) throw sameAsMissing()
  const access = await channelAccess(pool, member.userId, { organizationId: space?.id })
  if (space && !access.canRead(space.path)) throw sameAsMissing()
  return { access, space }
}
