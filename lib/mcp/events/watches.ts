import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'

import { channelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { workspaceId } from '@/lib/queue'
import { spacesOf } from '@/lib/spaces/membership'

import { parseFilters, TASK_CHANGED } from './contract'
import { eventOwner, isCurrentConsent } from './policy'
import { activeSubscriptions } from './store'

export const listWatches = async (userId: string) => {
  const [rows, spaces] = await Promise.all([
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
    spacesOf(db, userId),
  ])
  const byPath = new Map(spaces.map((space) => [space.path, space]))
  const parsed = rows.flatMap((row) => {
    const owner = eventOwner(row.principal)
    if (!row.expires || !isCurrentConsent(owner, { id: row.consentId, updatedAt: row.authorizedAt })) {
      return []
    }
    const filters = parseFilters(row.name, row.args)
    const space = filters.space === undefined ? undefined : byPath.get(filters.space)
    if (!space) {
      return []
    }
    return [{ row, owner, filters, space, expires: row.expires }]
  })
  const accesses = await Promise.all(
    parsed.map(async ({ owner, space }) => await channelAccess(db, userId, { organizationId: space.id, clientId: owner.clientId }))
  )
  return parsed.map(({ row, filters, space, expires }, index) => {
    const { channels, named } = accesses[index]
    const channel = filters.channel === undefined ? undefined : named(filters.channel)
    return {
      id: row.id,
      clientId: row.clientId,
      organizationId: space.id,
      tasks: row.name === TASK_CHANGED,
      filters,
      channel,
      readable: filters.channel === undefined ? channels.length > 0 : channel !== undefined,
      suspended: row.suspended,
      failing: row.lastError !== null,
      last: row.last,
      expires,
    }
  })
}

export const cancelWatch = async (userId: string, id: string) => {
  const owned = db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.userId, userId))
  const removed = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.sourceId, workspaceId()), inArray(subscriptions.consentId, owned)))
    .returning({ id: subscriptions.id })
  return removed.length === 1
}
