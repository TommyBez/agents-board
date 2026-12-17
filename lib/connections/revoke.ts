import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'
import { oauthAccessToken, oauthConsent, oauthRefreshToken } from '@/lib/db/schema'

export interface GrantHolder {
  userId: string
  clientId?: string
}

export async function revokeGrants(tx: Tx, { userId, clientId }: GrantHolder): Promise<void> {
  const matches = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    and(eq(table.userId, userId), clientId !== undefined ? eq(table.clientId, clientId) : undefined)
  await tx.delete(oauthConsent).where(matches(oauthConsent))
  for (const table of [oauthRefreshToken, oauthAccessToken]) {
    await tx.update(table).set({ revoked: sql`now()` }).where(and(matches(table), isNull(table.revoked)))
  }
}
