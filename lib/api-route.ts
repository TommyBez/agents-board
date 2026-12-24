import 'server-only'
import { isStalePage } from '@/lib/board/errors'
import { homePath } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import type { Channel, ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { openSpace } from '@/lib/spaces/access'
import { INTERNAL } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'
import { openSession } from '@/lib/spaces/session'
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

interface Workspace {
  session: SpaceSession
}

interface WorkspaceOrSpace {
  access: ChannelAccess
  space: Space | null
}

type MemberRequest<Reach> = Reach & { request: Request; member: SessionMember; query: URLSearchParams }
type Handler<Reach, Params> = (input: MemberRequest<Reach>, params: Params) => unknown

const memberRoute =
  <Reach, Params>(open: (member: SessionMember, query: URLSearchParams) => Promise<Reach>, handler: Handler<Reach, Params>) =>
  async (request: Request, segment: { params: Promise<Params> }) => {
    try {
      const member = await getSessionUser()
      if (!member) {
        throw new RouteError(401)
      }
      if (!member.onboarded) {
        throw new RouteError(403)
      }
      const query = new URL(request.url).searchParams
      const result = await handler({ ...(await open(member, query)), request, member, query }, await segment.params)
      return result instanceof Response ? result : Response.json(result, { headers: HEADERS })
    } catch (error) {
      const status = expectedStatus(error)
      if (!status) {
        throw error
      }
      return new Response(null, { status, headers: HEADERS })
    }
  }

const openWorkspace = async (member: SessionMember): Promise<Workspace> => {
  const session = await openSession(member, INTERNAL)
  if (!session) {
    throw sameAsMissing()
  }
  return { session }
}

const openWorkspaceOrSpace = async (member: SessionMember, query: URLSearchParams): Promise<WorkspaceOrSpace> => {
  const path = query.get('space')
  if (path === null) {
    const { session } = await openWorkspace(member)
    return { access: session.access, space: null }
  }
  const space = await openSpace(db, member.userId, path)
  const access = space && (await channelAccess(db, member.userId, { organizationId: space.id }))
  if (access?.canRead(homePath(path)) !== true) {
    throw sameAsMissing()
  }
  return { access, space }
}

export const workspaceRoute = <Params = object>(handler: Handler<Workspace, Params>) => memberRoute(openWorkspace, handler)

export const workspaceOrSpaceRoute = (handler: Handler<WorkspaceOrSpace, object>) => memberRoute(openWorkspaceOrSpace, handler)

export const channelIn = ({ access }: SpaceSession, name: string): Channel => {
  const channel = access.named(name)
  if (!channel) {
    throw sameAsMissing()
  }
  return channel
}

export const channelRoute = (handler: (channel: Channel, input: MemberRequest<Workspace>) => unknown) =>
  workspaceRoute<{ channel: string }>(async (input, { channel }) => await handler(channelIn(input.session, channel), input))
