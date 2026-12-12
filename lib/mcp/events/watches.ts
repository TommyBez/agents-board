import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { channelAccess } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { parseFilters, TASK_CHANGED } from './contract'
import { eventOwner, isCurrentConsent } from './policy'
import { activeSubscriptions } from './store'
import { workspaceId } from './source'

/** A person's active subscriptions. `readable` is false once the filtered channel was lost. */
export async function listWatches(userId: string) {
  const [access, rows] = await Promise.all([
    channelAccess(pool, userId),
    db
      .select({
        id: subscriptions.id,
        name: subscriptions.name,
        consentId: oauthConsent.id,
        clientId: oauthConsent.clientId,
        authorizedAt: oauthConsent.updatedAt,
        principal: subscriptions.principal,
        args: subscriptions.arguments,
        last: subscriptions.lastDeliveryAt,
        expires: subscriptions.expiresAt,
        suspended: subscriptions.suspended,
        lastError: subscriptions.lastError,
      })
      .from(subscriptions)
      .innerJoin(oauthConsent, eq(subscriptions.consentId, oauthConsent.id))
      .where(and(eq(oauthConsent.userId, userId), activeSubscriptions()))
      .orderBy(subscriptions.activatedAt),
  ])
  return rows.flatMap((row) => {
    if (!isCurrentConsent(eventOwner(row.principal), { id: row.consentId, updatedAt: row.authorizedAt })) return []
    const filters = parseFilters(row.name, row.args)
    return [
      {
        id: row.id,
        clientId: row.clientId,
        tasks: row.name === TASK_CHANGED,
        filters,
        readable: !filters.channel || access.canRead(filters.channel),
        suspended: row.suspended,
        failing: row.lastError !== null,
        last: row.last,
        expires: row.expires!,
      },
    ]
  })
}

export async function cancelWatch(userId: string, id: string) {
  const owned = db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.userId, userId))
  const removed = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.sourceId, workspaceId()), inArray(subscriptions.consentId, owned)))
    .returning({ id: subscriptions.id })
  return removed.length === 1
}
