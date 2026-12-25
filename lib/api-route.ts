import 'server-only'
import type { Account } from '@/lib/accounts/membership'
import { isStalePage } from '@/lib/board/errors'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { getSessionUser } from '@/lib/session'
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

const sessionRoute =
  <Reach>(open: (account: Account, query: URLSearchParams) => Promise<Reach> | Reach) =>
  <Params = object>(handler: (input: Reach & { request: Request; query: URLSearchParams }, params: Params) => unknown) =>
  async (request: Request, segment: { params: Promise<Params> }) => {
    try {
      const account = await getSessionUser()
      admit(account, 401)
      const query = new URL(request.url).searchParams
      const result = await handler({ ...(await open(account, query)), request, query }, await segment.params)
      return result instanceof Response ? result : Response.json(result, { headers: HEADERS })
    } catch (error) {
      if (error instanceof RouteError || isStalePage(error)) {
        return new Response(null, { status: error instanceof RouteError ? error.status : 400, headers: HEADERS })
      }
      throw error
    }
  }

const openWorkspace = async (member: Account) => {
  admit(member.onboarded, 403)
  admit(member.internal, 404)
  return { member, access: await channelAccess(db, member.userId, INTERNAL_SCOPE) }
}

const openWorkspaceOrSpace = async (member: Account, query: URLSearchParams) => {
  const path = query.get('space')
  if (path === null) {
    return { ...(await openWorkspace(member)), space: null }
  }
  admit(member.onboarded, 403)
  const space = await openSpace(member.userId, path)
  const access = space && (await channelAccess(db, member.userId, { organizationId: space.id }))
  admit(access?.canRead(path) === true, 404)
  return { member, access, space }
}

export const accountRoute = sessionRoute(() => ({}))
export const workspaceRoute = sessionRoute(openWorkspace)
export const workspaceOrSpaceRoute = sessionRoute(openWorkspaceOrSpace)
