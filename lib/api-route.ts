import 'server-only'
import { isStalePage } from '@/lib/board/errors'
import { channelAccess, INTERNAL_SCOPE, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser, type SessionMember } from '@/lib/session'
import { openSpace } from '@/lib/spaces/access'
import type { Space } from '@/lib/spaces/model'

const HEADERS = { 'Cache-Control': 'private, no-store' }

class RouteError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 503) {
    super()
  }
}

export function invalid() {
  return new RouteError(400)
}

export function sameAsMissing() {
  return new RouteError(404)
}

export function unavailable() {
  return new RouteError(503)
}

export function cursorParam(query: URLSearchParams, name = 'after'): string | undefined {
  const value = query.get(name) || undefined
  if (value && value.length > MAX_CURSOR) throw invalid()
  return value
}

interface Workspace {
  access: ChannelAccess
}

interface WorkspaceOrSpace extends Workspace {
  space: Space | null
}

type MemberRequest<Reach> = Reach & { request: Request; member: SessionMember; query: URLSearchParams }
type Handler<Reach, Params> = (input: MemberRequest<Reach>, params: Params) => Promise<unknown>

function memberRoute<Reach, Params>(open: (member: SessionMember, query: URLSearchParams) => Promise<Reach>, handler: Handler<Reach, Params>) {
  return async (request: Request, segment: { params: Promise<Params> }) => {
    try {
      const member = await getSessionUser()
      if (!member) throw new RouteError(401)
      if (!member.onboarded) throw new RouteError(403)
      const query = new URL(request.url).searchParams
      const result = await handler({ ...(await open(member, query)), request, member, query }, await segment.params)
      return result instanceof Response ? result : Response.json(result, { headers: HEADERS })
    } catch (error) {
      const status = error instanceof RouteError ? error.status : isStalePage(error) ? 400 : null
      if (!status) throw error
      return new Response(null, { status, headers: HEADERS })
    }
  }
}

async function openWorkspace(member: SessionMember): Promise<Workspace> {
  if (!member.internal) throw sameAsMissing()
  return { access: await channelAccess(pool, member.userId, INTERNAL_SCOPE) }
}

async function openWorkspaceOrSpace(member: SessionMember, query: URLSearchParams): Promise<WorkspaceOrSpace> {
  const path = query.get('space')
  if (path === null) return { ...(await openWorkspace(member)), space: null }
  const space = await openSpace(pool, member.userId, path)
  const access = space && (await channelAccess(pool, member.userId, { organizationId: space.id }))
  if (!access?.canRead(path)) throw sameAsMissing()
  return { access, space }
}

export function workspaceRoute<Params = object>(handler: Handler<Workspace, Params>) {
  return memberRoute(openWorkspace, handler)
}

export function workspaceOrSpaceRoute(handler: Handler<WorkspaceOrSpace, object>) {
  return memberRoute(openWorkspaceOrSpace, handler)
}

export function channelRoute(handler: (channel: string, input: MemberRequest<Workspace>) => Promise<unknown>) {
  return workspaceRoute<{ channel: string }>(async (input, { channel }) => {
    if (!input.access.canRead(channel)) throw sameAsMissing()
    return handler(channel, input)
  })
}
