import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { readAccount } from '@/lib/accounts/membership'
import type { Member } from '@/lib/accounts/membership'
import { liveConnection } from '@/lib/connections/live'
import type { LiveConnection } from '@/lib/connections/live'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { db } from '@/lib/db'

const tokenFacts = z.object({ userId: z.string(), clientId: z.string(), scopes: z.array(z.string()), issuedAt: z.number() })
export type TokenFacts = z.infer<typeof tokenFacts>

type GrantCheck = ({ ok: true; member: Member } & LiveConnection) | { ok: false; reason: string }

export const tokenOf = (authInfo: AuthInfo | undefined): TokenFacts => tokenFacts.parse(authInfo?.extra?.token)

export const currentGrant = async (userId: string, clientId: string): Promise<GrantCheck> => {
  const [account, connection] = await Promise.all([readAccount(userId), liveConnection(db, userId, clientId)])
  if (!account) {
    return { ok: false, reason: 'The account that authorized this client no longer exists.' }
  }
  if (account.suspended) {
    return { ok: false, reason: 'The account that authorized this client is suspended.' }
  }
  if (!connection) {
    return { ok: false, reason: 'This client is no longer authorized to use the board: check its spaces or connect it again.' }
  }
  return { ok: true, member: account.member, ...connection }
}

export const checkGrant = async (token: TokenFacts): Promise<GrantCheck> => {
  const grant = await currentGrant(token.userId, token.clientId)
  if (!grant.ok) {
    return grant
  }

  const grantedAt = Math.floor(grant.authorizedAt.getTime() / 1000)
  if (!Number.isFinite(token.issuedAt) || token.issuedAt < grantedAt) {
    return { ok: false, reason: 'This token was issued before the current authorization: get a new one (refresh or reconnect).' }
  }

  const scopes = token.scopes.filter((scope) => grant.scopes.includes(scope))
  if (!scopes.includes(MCP_READ_SCOPE)) {
    return { ok: false, reason: 'This client is no longer authorized to read the board: connect it again.' }
  }
  const tokenWrites = scopes.includes(MCP_WRITE_SCOPE)
  return {
    ...grant,
    scopes,
    spaces: grant.spaces.map((entry) => ({ ...entry, canWrite: entry.canWrite && tokenWrites })),
  }
}
