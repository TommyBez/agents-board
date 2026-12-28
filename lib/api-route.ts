import 'server-only'
import { isStalePage } from '@/lib/board/errors'
import type { Channel } from '@/lib/channels/visibility'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { viewSession } from '@/lib/spaces/session'
import type { SpaceSession } from '@/lib/spaces/session'

const HEADERS = { 'Cache-Control': 'private, no-store' }

class RouteError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 503

  constructor(status: 400 | 401 | 403 | 404 | 503) {
    super()
    this.name = 'RouteError'
    this.status = status
  }
}

export const invalid = () => new RouteError(400)

export const sameAsMissing = () => new RouteError(404)

export const unavailable = () => new RouteError(503)

const expectedStatus = (error: unknown) => {
  if (error instanceof RouteError) {
    return error.status
  }
  return isStalePage(error) ? 400 : null
}

export const cursorParam = (query: URLSearchParams, name = 'after'): string | undefined => {
  const value = query.get(name) ?? ''
  if (value.length > MAX_CURSOR) {
    throw invalid()
  }
  return value === '' ? undefined : value
}

interface MemberRequest {
  request: Request
  member: SessionMember
  query: URLSearchParams
}

type SpaceRequest = Omit<MemberRequest, 'member'> & { session: SpaceSession }

export const memberRoute =
  <Params = object>(handler: (input: MemberRequest, params: Params) => unknown) =>
  async (request: Request, segment: { params: Promise<Params> }) => {
    try {
      const member = await getSessionUser()
      if (!member) {
        throw new RouteError(401)
      }
      if (!member.onboarded) {
        throw new RouteError(403)
      }
      const result = await handler({ request, member, query: new URL(request.url).searchParams }, await segment.params)
      return result instanceof Response ? result : Response.json(result, { headers: HEADERS })
    } catch (error) {
      const status = expectedStatus(error)
      if (!status) {
        throw error
      }
      return new Response(null, { status, headers: HEADERS })
    }
  }

export const spaceRoute = <Params extends { space: string }>(handler: (input: SpaceRequest, params: Params) => unknown) =>
  memberRoute<Params>(async ({ member, ...input }, params) => {
    const session = await viewSession(member, params.space)
    if (!session) {
      throw sameAsMissing()
    }
    return await handler({ ...input, session }, params)
  })

export const channelIn = ({ access }: SpaceSession, name: string): Channel => {
  const channel = access.named(name)
  if (!channel) {
    throw sameAsMissing()
  }
  return channel
}
