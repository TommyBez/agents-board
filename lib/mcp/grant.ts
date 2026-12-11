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
  updatedAt: Date | string
  clientName: string | null
  usable: boolean
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * Whether a consent still lets its client use the board, as SQL conditions on a consent `s` joined to
 * its client `c`: the client is not disabled, the consent grants board:read and covers this MCP resource
 * (when it names resources at all). MCP access, identity takeover and directory activity all use it.
 */
export const USABLE_GRANT = sql`(
  not coalesce(c."disabled", false)
  and s."scopes" @> jsonb_build_array(${MCP_READ_SCOPE}::text)
  and (
    jsonb_typeof(s."resources") is distinct from 'array'
    or jsonb_array_length(s."resources") = 0
    or exists (select 1 from jsonb_array_elements_text(s."resources") r where rtrim(r, '/') = ${MCP_RESOURCE_URL})
  )
)`

/**
 * The scopes this token may use now, or why it may not be used at all:
 * - the person still exists, is verified and not suspended (loadMember);
 * - the client still exists, and the person's consent to it is still usable (USABLE_GRANT);
 * - the token was issued under the current consent: a token signed before the person last granted
 *   (or re-granted, e.g. downgraded to read-only) is refused. Refresh tokens issued before a grant
 *   change are deleted by the database (the trigger in drizzle/0001_end_tokens_of_old_grant.sql), so they can't mint new ones;
 * - the scopes are the token's scopes that the consent still grants.
 */
export async function checkGrant(token: TokenFacts): Promise<GrantCheck> {
  const [member, { rows }] = await Promise.all([
    loadMember(token.userId),
    db.execute<GrantRow>(sql`
      select s."scopes", s."updatedAt", c."name" as "clientName", ${USABLE_GRANT} as "usable"
      from "oauthConsent" s
      join "oauthClient" c on c."clientId" = s."clientId"
      where s."userId" = ${token.userId} and s."clientId" = ${token.clientId}
    `),
  ])
  if (!member.ok) return { ok: false, reason: member.reason }
  const grant = rows[0]
  if (!grant?.usable) return { ok: false, reason: 'This client is no longer authorized to use the board: connect it again.' }

  const grantedAt = Math.floor(new Date(grant.updatedAt).getTime() / 1000)
  if (!Number.isFinite(token.issuedAt) || token.issuedAt < grantedAt) {
    return { ok: false, reason: 'This token was issued before the current authorization: get a new one (refresh or reconnect).' }
  }

  const granted = new Set(strings(grant.scopes))
  const scopes = token.scopes.filter((scope) => granted.has(scope))
  if (!scopes.includes(MCP_READ_SCOPE)) return { ok: false, reason: 'This client is no longer authorized to read the board: connect it again.' }
  return { ok: true, member: member.member, clientName: grant.clientName, scopes }
}
