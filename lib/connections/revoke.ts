import 'server-only'
import { and, eq, isNull, or, sql } from 'drizzle-orm'

import { cancelSchedules, scheduleOwners } from '@/lib/board/schedules'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { oauthAccessToken, oauthConsent, oauthRefreshToken } from '@/lib/db/schema'

interface GrantHolder {
  userId: string
  clientId?: string
}

export const revokeGrants = async (tx: Tx, holders: GrantHolder[]): Promise<void> => {
  if (!holders.length) {
    return
  }
  const matches = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    or(
      ...holders.map(({ userId, clientId }) =>
        and(eq(table.userId, userId), clientId === undefined ? undefined : eq(table.clientId, clientId))
      )
    )
  await tx.delete(oauthConsent).where(matches(oauthConsent))
  await Array.fromAsync([oauthRefreshToken, oauthAccessToken], async (table) => {
    await tx
      .update(table)
      .set({ revoked: sql`now()` })
      .where(and(matches(table), isNull(table.revoked)))
  })
}

export const revokeAgentAccess = async (holder: GrantHolder): Promise<void> => {
  await db.transaction(async (tx) => {
    await revokeGrants(tx, [holder])
  })
  await cancelSchedules({ profiles: await scheduleOwners(holder.userId, holder.clientId) })
}
