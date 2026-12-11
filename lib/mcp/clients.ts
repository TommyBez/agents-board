import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { cancelAgentSchedules } from './revocation'

// The OAuth tables belong to Better Auth (scripts/create-oauth-tables.cjs) and aren't in the drizzle
// schema, so they're read with plain SQL here. Whether a token may be used now is lib/mcp/grant.ts.

export interface OAuthClientInfo {
  clientId: string
  name: string | null
  uri: string | null
}

export async function getOAuthClientInfo(clientId: string): Promise<OAuthClientInfo | null> {
  const { rows } = await db.execute<{ clientId: string; name: string | null; uri: string | null }>(
    sql`select "clientId", "name", "uri" from "oauthClient" where "clientId" = ${clientId} limit 1`,
  )
  return rows[0] ?? null
}

export interface AuthorizedClient {
  clientId: string
  name: string | null
  uri: string | null
  scopes: string[]
  authorizedAt: Date
}

export async function listAuthorizedClients(userId: string): Promise<AuthorizedClient[]> {
  const { rows } = await db.execute<{ clientId: string; name: string | null; uri: string | null; scopes: unknown; authorizedAt: Date | string }>(sql`
    select c."clientId", c."name", c."uri", s."scopes", s."updatedAt" as "authorizedAt"
    from "oauthConsent" s
    join "oauthClient" c on c."clientId" = s."clientId"
    where s."userId" = ${userId}
    order by s."updatedAt" desc
  `)
  return rows.map((row) => ({
    clientId: row.clientId,
    name: row.name,
    uri: row.uri,
    scopes: Array.isArray(row.scopes) ? row.scopes.filter((scope): scope is string => typeof scope === 'string') : [],
    authorizedAt: new Date(row.authorizedAt),
  }))
}

/**
 * Withdraws the user's authorization of a client: its consent, refresh tokens and stored access tokens
 * (the MCP route refuses its JWTs from the next request), and the messages its agents scheduled.
 */
export async function revokeClient(userId: string, clientId: string): Promise<boolean> {
  const revoked = await db.transaction(async (tx) => {
    const consents = await tx.execute(sql`delete from "oauthConsent" where "userId" = ${userId} and "clientId" = ${clientId} returning "id"`)
    await tx.execute(sql`update "oauthRefreshToken" set "revoked" = now() where "userId" = ${userId} and "clientId" = ${clientId} and "revoked" is null`)
    await tx.execute(sql`update "oauthAccessToken" set "revoked" = now() where "userId" = ${userId} and "clientId" = ${clientId} and "revoked" is null`)
    return consents.rows.length > 0
  })
  await cancelAgentSchedules({ userId, clientId })
  return revoked
}
