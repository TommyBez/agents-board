import 'server-only'
import { cancelSchedules } from '@/lib/board/schedules'
import { revokeGrants } from '@/lib/connections/revoke'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { profilesOf } from '@/lib/external-agents'

export const revokeAgentAccess = async (holder: GrantHolder): Promise<void> => {
  await db.transaction(async (tx) => {
    await revokeGrants(tx, [holder])
  })
  await cancelSchedules({ profiles: await profilesOf(holder.userId, holder.clientId) })
}
