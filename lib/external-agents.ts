import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { activeAccount } from '@/lib/accounts/membership'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile, user } from '@/lib/db/schema'
import { identityCanWrite, identityHasGrant } from '@/lib/mcp/clients'

export interface ExternalAgentIdentity {
  profile: string
  agentName: string
  userId: string
  userHandle: string | null
  active: boolean
  canWrite: boolean
}

export type Identities = ReadonlyMap<string, ExternalAgentIdentity>

export async function listExternalAgentIdentities(organizationId = 'interno'): Promise<Identities> {
  const rows = await db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      userId: mcpAgentIdentity.userId,
      userHandle: profile.handle,
      canWrite: sql<boolean>`${identityCanWrite}`,
      active: sql<boolean>`${mcpAgentIdentity.deletedAt} is null and ${activeAccount} and ${identityHasGrant}`,
    })
    .from(mcpAgentIdentity)
    .leftJoin(profile, eq(profile.userId, mcpAgentIdentity.userId))
    .innerJoin(user, eq(user.id, mcpAgentIdentity.userId))
    .where(eq(mcpAgentIdentity.organizationId, organizationId))
  return new Map(rows.map((row) => [row.profile, row]))
}

export async function scheduleOwners(userId: string, clientId?: string): Promise<Set<string>> {
  const rows = await db
    .select({ profile: mcpAgentIdentity.profile })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), clientId !== undefined ? eq(mcpAgentIdentity.clientId, clientId) : undefined))
  const owners = new Set(rows.map((row) => row.profile))
  if (clientId === undefined) {
    const [person] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, userId))
    if (person) owners.add(person.handle)
  }
  return owners
}
