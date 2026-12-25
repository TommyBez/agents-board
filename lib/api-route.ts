import 'server-only'
import { isStalePage } from '@/lib/board/errors'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { openSpace } from '@/lib/spaces/access'

const HEADERS = { 'Cache-Control': 'private, no-store' }

type Status = 400 | 401 | 403 | 404 | 503

class RouteError extends Error {
  readonly status: Status

  constructor(status: Status) {
    super()
    this.name = 'RouteError'
    this.status = status
  }
}

export const admit: (condition: boolean | object | null | undefined, status: Status) => asserts condition = (condition, status) => {
  if (condition === false || condition === null || condition === undefined) {
    throw new RouteError(status)
  }
}

export const cursorParam = (query: URLSearchParams, name = 'after'): string | undefined => {
  const value = query.get(name) ?? ''
  admit(value.length <= MAX_CURSOR, 400)
  return value === '' ? undefined : value
}

type MemberRequest<Reach> = Reach & { request: Request; member: SessionMember; query: URLSearchParams }
type Handler<Reach, Params> = (input: MemberRequest<Reach>, params: Params) => unknown

const memberRoute =
  <Reach, Params>(open: (member: SessionMember, query: URLSearchParams) => Promise<Reach>, handler: Handler<Reach, Params>) =>
  async (request: Request, segment: { params: Promise<Params> }) => {
    try {
      const member = await getSessionUser()
      admit(member, 401)
      admit(member.onboarded, 403)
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
  admit(member.internal, 404)
  return { access: await channelAccess(db, member.userId, INTERNAL_SCOPE) }
}

const openWorkspaceOrSpace = async (member: SessionMember, query: URLSearchParams) => {
  const path = query.get('space')
  if (path === null) {
    return { ...(await openWorkspace(member)), space: null }
  }
  const space = await openSpace(db, member.userId, path)
  const access = space && (await channelAccess(db, member.userId, { organizationId: space.id }))
  admit(access?.canRead(path) === true, 404)
  return { access, space }
}

type Workspace = Awaited<ReturnType<typeof openWorkspace>>
type WorkspaceOrSpace = Awaited<ReturnType<typeof openWorkspaceOrSpace>>

export const workspaceRoute = <Params = object>(handler: Handler<Workspace, Params>) => memberRoute(openWorkspace, handler)

export const workspaceOrSpaceRoute = (handler: Handler<WorkspaceOrSpace, object>) => memberRoute(openWorkspaceOrSpace, handler)

export const channelRoute = (handler: (channel: string, input: MemberRequest<Workspace>) => unknown) =>
  workspaceRoute<{ channel: string }>(async (input, { channel }) => {
    admit(input.access.canRead(channel), 404)
    return await handler(channel, input)
  })
