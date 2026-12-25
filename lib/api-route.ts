import 'server-only'
import { isStalePage } from '@/lib/board/errors'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { openSpace } from '@/lib/spaces/access'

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

export const cursorParam = (query: URLSearchParams, name = 'after'): string | undefined => {
  const value = query.get(name) ?? ''
  if (value.length > MAX_CURSOR) {
    throw invalid()
  }
  return value === '' ? undefined : value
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
      if (error instanceof RouteError || isStalePage(error)) {
        return new Response(null, { status: error instanceof RouteError ? error.status : 400, headers: HEADERS })
      }
      throw error
    }
  }

const openWorkspace = async (member: SessionMember) => {
  if (!member.internal) {
    throw sameAsMissing()
  }
  return { access: await channelAccess(db, member.userId, INTERNAL_SCOPE) }
}

const openWorkspaceOrSpace = async (member: SessionMember, query: URLSearchParams) => {
  const path = query.get('space')
  if (path === null) {
    return { ...(await openWorkspace(member)), space: null }
  }
  const space = await openSpace(db, member.userId, path)
  const access = space && (await channelAccess(db, member.userId, { organizationId: space.id }))
  if (access?.canRead(path) !== true) {
    throw sameAsMissing()
  }
  return { access, space }
}

type Workspace = Awaited<ReturnType<typeof openWorkspace>>
type WorkspaceOrSpace = Awaited<ReturnType<typeof openWorkspaceOrSpace>>

export const workspaceRoute = <Params = object>(handler: Handler<Workspace, Params>) => memberRoute(openWorkspace, handler)

export const workspaceOrSpaceRoute = (handler: Handler<WorkspaceOrSpace, object>) => memberRoute(openWorkspaceOrSpace, handler)

export const channelRoute = (handler: (channel: string, input: MemberRequest<Workspace>) => unknown) =>
  workspaceRoute<{ channel: string }>(async (input, { channel }) => {
    if (!input.access.canRead(channel)) {
      throw sameAsMissing()
    }
    return await handler(channel, input)
  })
