import 'server-only'
import { and, eq } from 'drizzle-orm'

import type { ExternalAgentIdentity, Identities } from '@/lib/agents'
import { connectionOf, contacted, grantedConnections, grantsWrite, isLive } from '@/lib/connections/live'
import { db, pool } from '@/lib/db'
import { mcpAgentIdentity, profile } from '@/lib/db/schema'

export const listExternalAgentIdentities = async (organizationId: string): Promise<Identities> => {
  const { rows } = await pool.query<ExternalAgentIdentity>(
    `select i.profile, i."agentName", i."userId", p.handle as "userHandle",
       i."deletedAt" is null and live.write is not null as active, coalesce(live.write, false) as "canWrite",
       i."lastSeenAt", coalesce(live.purpose, '') as purpose, coalesce(live.contacted, false) as contacted
     from mcp_agent_identity i left join profile p on p."userId" = i."userId"
     left join lateral (
       select ${grantsWrite} as write, sc.purpose, ${contacted} as contacted ${grantedConnections} where ${isLive} and ${connectionOf('i')}
     ) live on true
     where i."organizationId" = $1 order by i."agentName"`,
    [organizationId]
  )
  return new Map(rows.map((row) => [row.profile, row]))
}

export const scheduleOwners = async (userId: string, clientId?: string): Promise<Set<string>> => {
  const rows = await db
    .select({ profile: mcpAgentIdentity.profile })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), clientId === undefined ? undefined : eq(mcpAgentIdentity.clientId, clientId)))
  const owners = new Set(rows.map((row) => row.profile))
  if (clientId === undefined) {
    const [person] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, userId))
    if (person !== undefined) {
      owners.add(person.handle)
    }
  }
  return owners
}
