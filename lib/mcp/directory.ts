import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { accountNotSuspended } from '@/lib/accounts/membership'
import type { Identities } from '@/lib/board/actors'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile, user } from '@/lib/db/schema'
import { identityCanWrite, identityHasGrant } from './clients'

// Keep inactive identities for attribution. Only active ones belong in pickers and directories.
export async function listExternalAgentIdentities(): Promise<Identities> {
  const rows = await db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      userId: mcpAgentIdentity.userId,
      userHandle: profile.handle,
      canWrite: sql<boolean>`${identityCanWrite}`,
      active: sql<boolean>`${mcpAgentIdentity.deletedAt} is null and ${accountNotSuspended} and ${identityHasGrant}`,
    })
    .from(mcpAgentIdentity)
    .leftJoin(profile, eq(profile.userId, mcpAgentIdentity.userId))
    .innerJoin(user, eq(user.id, mcpAgentIdentity.userId))
  return new Map(rows.map((row) => [row.profile, row]))
}
