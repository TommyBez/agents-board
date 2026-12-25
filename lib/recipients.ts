import { and, eq, inArray, sql } from 'drizzle-orm'

import { fullName } from './accounts/profile'
import type { Identities } from './agents'
import { externalAuthor } from './board/actors'
import type { ReadableChannel } from './channels/visibility'
import { contacted, grantedConnection, identityUses } from './connections/live'
import type { Database } from './db/database'
import { channelMember, mcpAgentIdentity, profile } from './db/schema'
import { activeMembership } from './spaces/membership'
import { INTERNAL } from './spaces/model'

export const externalIdentities = async (
  db: Database,
  organizationId: string,
  order: 'agentName' | 'profile' = 'agentName'
): Promise<Identities> => {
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
    .orderBy(mcpAgentIdentity[order])
  return new Map(rows.map((row) => [row.profile, row]))
}

const membersOf = async (db: Database, path: string): Promise<string[]> => {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return rows.map(({ userId }) => userId)
}

export const recipients = async (db: Database, channel: ReadableChannel | undefined, loadIdentities: () => Promise<Identities>) => {
  const members = channel?.isPrivate === true ? await membersOf(db, channel.path) : undefined
  const [people, identities] = await Promise.all([
    db
      .select({ handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName })
      .from(activeMembership)
      .innerJoin(profile, eq(profile.userId, activeMembership.userId))
      .where(and(eq(activeMembership.id, INTERNAL), members && inArray(profile.userId, members)))
      .orderBy(profile.handle),
    loadIdentities(),
  ])
  return {
    members,
    identities,
    people: people.map(({ handle, firstName, lastName }) => ({ handle, name: fullName(firstName, lastName), kind: 'human' as const })),
    agents: [...identities.values()]
      .filter(({ active, userId }) => active && (!members || members.includes(userId)))
      .map((identity) => ({ ...externalAuthor(identity), canWrite: identity.canWrite })),
  }
}
