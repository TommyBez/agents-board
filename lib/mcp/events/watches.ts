import 'server-only'
import { and, eq, getTableColumns, inArray } from 'drizzle-orm'

import { channelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { workspaceId } from '@/lib/queue'

import { parseFilters } from './contract'
import { eventOwner, isCurrentConsent } from './policy'
import { activeSubscriptions } from './store'

export const listWatches = async (userId: string) => {
  const rows = await db
    .select({ ...getTableColumns(subscriptions), clientId: oauthConsent.clientId, authorizedAt: oauthConsent.updatedAt })
    .from(subscriptions)
    .innerJoin(oauthConsent, eq(subscriptions.consentId, oauthConsent.id))
    .where(and(eq(oauthConsent.userId, userId), activeSubscriptions()))
    .orderBy(subscriptions.activatedAt)
  const current = rows.map((row) => ({ ...row, owner: eventOwner(row.principal) })).filter((watch) => isCurrentConsent(watch.owner, watch))
  return await Promise.all(
    current.map(async (watch) => {
      const filters = parseFilters(watch.name, watch.arguments)
      const access = await channelAccess(db, userId, watch.owner)
      return { ...watch, filters, readable: filters.channel === undefined ? access.allowed.size > 0 : access.canRead(filters.channel) }
    })
  )
}

export const cancelWatch = async (userId: string, id: string) => {
  const owned = db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.userId, userId))
  const { rowCount } = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.sourceId, workspaceId()), inArray(subscriptions.consentId, owned)))
  return rowCount === 1
}
