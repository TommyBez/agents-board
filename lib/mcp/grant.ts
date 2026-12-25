import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { readAccount } from '@/lib/accounts/membership'
import { grantedConnection, liveThrough } from '@/lib/connections/live'
import { MCP_READ_SCOPE } from '@/lib/connections/scopes'
import { db } from '@/lib/db'

const tokenFacts = z.object({ userId: z.string(), clientId: z.string(), scopes: z.array(z.string()), issuedAt: z.number() })
type TokenFacts = z.infer<typeof tokenFacts>

export const tokenOf = (authInfo: AuthInfo | undefined): TokenFacts => tokenFacts.parse(authInfo?.extra?.token)

export const currentGrant = async (userId: string, clientId: string) => {
  const [account, [connection]] = await Promise.all([
    readAccount(userId),
    db.select().from(grantedConnection).where(liveThrough(userId, clientId)),
  ])
  if (!account) {
    return { ok: false as const, reason: 'The account that authorized this client no longer exists.' }
  }
  const { email: _, suspended, ...member } = account
  if (suspended) {
    return { ok: false as const, reason: 'The account that authorized this client is suspended.' }
  }
  if (connection === undefined) {
    return { ok: false as const, reason: 'This client is no longer authorized to use the board: connect it again.' }
  }
  return { ok: true as const, member, ...connection }
}

export const checkGrant = async (token: TokenFacts) => {
  const grant = await currentGrant(token.userId, token.clientId)
  if (!grant.ok) {
    return grant
  }

  const grantedAt = Math.floor(grant.authorizedAt.getTime() / 1000)
  if (token.issuedAt < grantedAt) {
    return { ok: false as const, reason: 'This token was issued before the current authorization: get a new one (refresh or reconnect).' }
  }

  const scopes = token.scopes.filter((scope) => grant.scopes.includes(scope))
  if (!scopes.includes(MCP_READ_SCOPE)) {
    return { ok: false as const, reason: 'This client is no longer authorized to read the board: connect it again.' }
  }
  return { ...grant, scopes }
}
