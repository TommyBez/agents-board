import 'server-only'
import { and, eq, sql } from 'drizzle-orm'

import { readAccount } from '@/lib/accounts/membership'
import { DEV_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { contacted, grantedConnection, identityUses } from '@/lib/connections/live'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile } from '@/lib/db/schema'

export const listExternalAgentIdentities = async (organizationId: string): Promise<Identities> => {
  const rows = await db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      userId: mcpAgentIdentity.userId,
      userHandle: profile.handle,
      active: sql<boolean>`${mcpAgentIdentity.deletedAt} is null and ${grantedConnection.clientId} is not null`,
      canWrite: sql<boolean>`coalesce(${grantedConnection.canWrite}, false)`,
      lastSeenAt: mcpAgentIdentity.lastSeenAt,
      purpose: sql<string>`coalesce(${grantedConnection.connectionPurpose}, '')`,
      contacted: sql<boolean>`coalesce(${contacted(grantedConnection)}, false)`,
    })
    .from(mcpAgentIdentity)
    .leftJoin(profile, eq(profile.userId, mcpAgentIdentity.userId))
    .leftJoin(grantedConnection, and(grantedConnection.live, identityUses(grantedConnection)))
    .where(eq(mcpAgentIdentity.organizationId, organizationId))
    .orderBy(mcpAgentIdentity.agentName)
  return new Map(rows.map((row) => [row.profile, row]))
}

export const scheduleOwners = async (userId: string, clientId?: string): Promise<Set<string>> => {
  const rows = await db
    .select({ profile: mcpAgentIdentity.profile })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), clientId === undefined ? undefined : eq(mcpAgentIdentity.clientId, clientId)))
  const owners = new Set(rows.map((row) => row.profile))
  const account = clientId === undefined ? await readAccount(userId) : null
  if (account?.member.onboarded === true) {
    owners.add(account.member.handle)
    if (account.member.isAdmin) {
      owners.add(DEV_PROFILE)
    }
  }
  return owners
}
