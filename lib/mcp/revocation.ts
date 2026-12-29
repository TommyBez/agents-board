import 'server-only'
import { and, eq } from 'drizzle-orm'

import { cancelSchedules } from '@/lib/board/schedules'
import { revokeGrants } from '@/lib/connections/revoke'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { spaceConnection } from '@/lib/db/schema'
import { profilesOf } from '@/lib/external-agents'

export const revokeAgentAccess = async (holder: GrantHolder): Promise<void> => {
  await db.transaction(async (tx) => {
    await revokeGrants(tx, [holder])
    const match = and(
      eq(spaceConnection.userId, holder.userId),
      holder.clientId === undefined ? undefined : eq(spaceConnection.clientId, holder.clientId)
    )
    await tx.delete(spaceConnection).where(and(match, eq(spaceConnection.enabled, true)))
    await tx
      .update(spaceConnection)
      .set({ access: 'none' })
      .where(and(match, eq(spaceConnection.enabled, false)))
  })
  await cancelSchedules({ profiles: await profilesOf(holder.userId, holder.clientId) })
}
