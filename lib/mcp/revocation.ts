import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { cancelSchedules } from '@/lib/board/schedules'
import { db } from '@/lib/db'
import { oauthAccessToken, oauthConsent, oauthRefreshToken } from '@/lib/db/schema'
import { scheduleOwners } from '@/lib/external-agents'

// Suspension revokes all clients. Disconnecting one app must leave the others alone.
export async function revokeAgentAccess(scope: { userId: string; clientId?: string }): Promise<void> {
  const matches = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    and(eq(table.userId, scope.userId), scope.clientId !== undefined ? eq(table.clientId, scope.clientId) : undefined)

  await db.transaction(async (tx) => {
    await tx.delete(oauthConsent).where(matches(oauthConsent))
    for (const table of [oauthRefreshToken, oauthAccessToken]) {
      await tx.update(table).set({ revoked: sql`now()` }).where(and(matches(table), isNull(table.revoked)))
    }
  })
  // Always retry Board cleanup, even if a previous attempt committed the transaction.
  await cancelSchedules({ profiles: await scheduleOwners(scope.userId, scope.clientId) })
}
