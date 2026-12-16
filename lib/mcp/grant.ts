import 'server-only'
import { boardGrant } from './clients'
import { MCP_READ_SCOPE } from './scopes'
import type { Member } from '@/lib/accounts/membership'
import { loadMember } from './member'

export interface TokenFacts {
  userId: string
  clientId: string
  scopes: string[]
  issuedAt: number
}

type GrantCheck =
  | { ok: true; member: Member; clientName: string | null; scopes: string[]; consentId: string; authorizedAt: Date; organizationId: string }
  | { ok: false; reason: string }

export async function checkGrant(token: TokenFacts): Promise<GrantCheck> {
  const [member, grant] = await Promise.all([loadMember(token.userId), boardGrant(token.userId, token.clientId)])
  if (!member.ok) return member
  if (!grant) return { ok: false, reason: 'This client is no longer authorized to use the board: connect it again.' }

  const grantedAt = Math.floor(grant.updatedAt.getTime() / 1000)
  if (!Number.isFinite(token.issuedAt) || token.issuedAt < grantedAt) {
    return { ok: false, reason: 'This token was issued before the current authorization: get a new one (refresh or reconnect).' }
  }

  const scopes = token.scopes.filter((scope) => grant.scopes.includes(scope))
  if (!scopes.includes(MCP_READ_SCOPE)) return { ok: false, reason: 'This client is no longer authorized to read the board: connect it again.' }
  return {
    ok: true,
    member: member.member,
    clientName: grant.clientName,
    scopes,
    consentId: grant.consentId,
    authorizedAt: grant.updatedAt,
    organizationId: grant.organizationId,
  }
}
