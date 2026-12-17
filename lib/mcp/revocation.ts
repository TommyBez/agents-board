import 'server-only'
import { cancelSchedules } from '@/lib/board/schedules'
import { revokeGrants, type GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { scheduleOwners } from '@/lib/external-agents'

export async function revokeAgentAccess(holder: GrantHolder): Promise<void> {
  await db.transaction((tx) => revokeGrants(tx, holder))
  await cancelSchedules({ profiles: await scheduleOwners(holder.userId, holder.clientId) })
}
