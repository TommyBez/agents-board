import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { MCP_READ_SCOPE, MCP_RESOURCE_URL } from './config'
import { loadMember, type McpMember } from './member'

// What an access token may do is decided by the grant as it is NOW, not as it was when the token was
// signed: access tokens are JWTs that live until they expire, and refresh tokens keep the scopes they
// were issued with (better-auth's refresh grant never re-reads the consent). So every MCP request,
// and wait_for_activity again before it hands out an event, checks the token against the live grant.

/** What the route read from the verified JWT. */
export interface TokenFacts {
  userId: string
  clientId: string
  /** The `scope` claim, as issued. */
  scopes: string[]
  /** The `iat` claim, in seconds. */
  issuedAt: number
}

export type GrantCheck =
  | { ok: true; member: McpMember; clientName: string | null; scopes: string[] }
  | { ok: false; reason: string }

type GrantRow = {
  scopes: unknown
  resources: unknown
  updatedAt: Date | string
  clientName: string | null
  disabled: boolean | null
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * The scopes this token may use now, or why it may not be used at all:
 * - the person still exists, is verified and not suspended (loadMember);
 * - the client still exists and is not disabled, and the person's consent to it still exists;
 * - the consent covers this MCP resource (when it names resources at all);
 * - the token was issued under the current consent: a token signed before the person last granted
 *   (or re-granted, e.g. downgraded to read-only) is refused. Refresh tokens issued before a grant
 *   change are deleted by the database (scripts/create-mcp-tables.cjs), so they can't mint new ones;
 * - the scopes are the token's scopes that the consent still grants.
 */
export async function checkGrant(token: TokenFacts): Promise<GrantCheck> {
  const [member, { rows }] = await Promise.all([
    loadMember(token.userId),
    db.execute<GrantRow>(sql`
      select s."scopes", s."resources", s."updatedAt", c."name" as "clientName", c."disabled"
      from "oauthConsent" s
      join "oauthClient" c on c."clientId" = s."clientId"
      where s."userId" = ${token.userId} and s."clientId" = ${token.clientId}
      order by s."updatedAt" desc
      limit 1
    `),
  ])
  if (!member.ok) return { ok: false, reason: member.reason }
  const grant = rows[0]
  if (!grant || grant.disabled) return { ok: false, reason: 'This client is no longer authorized: connect it again.' }

  const resources = strings(grant.resources)
  if (resources.length > 0 && !resources.some((resource) => resource.replace(/\/+$/, '') === MCP_RESOURCE_URL)) {
    return { ok: false, reason: 'This client is not authorized for the board: connect it again.' }
  }

  const grantedAt = Math.floor(new Date(grant.updatedAt).getTime() / 1000)
  if (!Number.isFinite(token.issuedAt) || token.issuedAt < grantedAt) {
    return { ok: false, reason: 'This token was issued before the current authorization: get a new one (refresh or reconnect).' }
  }

  const granted = new Set(strings(grant.scopes))
  const scopes = token.scopes.filter((scope) => granted.has(scope))
  if (!scopes.includes(MCP_READ_SCOPE)) return { ok: false, reason: 'This client is no longer authorized to read the board: connect it again.' }
  return { ok: true, member: member.member, clientName: grant.clientName, scopes }
}
