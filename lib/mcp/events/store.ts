import 'server-only'
import { randomUUID } from 'node:crypto'
import { ProtocolError } from '@modelcontextprotocol/server'
import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { ExperimentalMcpSubscriptionStore, ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { parseFilters } from './contract'
import { seal, unseal } from './crypto'
import { MAX_SUBSCRIPTIONS, PROOF_REUSE_MS, RESERVATION_MS } from './limits'
import { eventDefinition, eventOwner, isCurrentConsent } from './policy'
import { eventsEnabled, workspaceId } from './source'

type Subscription = typeof subscriptions.$inferSelect
/** A verified subscription: upsert sets these together. */
type ActiveSubscription = Subscription & { endpoint: string; generation: string; activatedAt: Date; expiresAt: Date }

/** Verified and unexpired, including paused ones. */
export function activeSubscriptions(sourceId = workspaceId()) {
  return and(eq(subscriptions.sourceId, sourceId), gt(subscriptions.expiresAt, sql`now()`))
}

export function liveSubscriptions(sourceId = workspaceId()) {
  return and(activeSubscriptions(sourceId), eq(subscriptions.suspended, false))
}

export async function liveSubscription(id: string, generation: string) {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(and(liveSubscriptions(), eq(subscriptions.id, id), eq(subscriptions.generation, generation)))
  return row as ActiveSubscription | undefined
}

export async function openEndpoint(subscription: { id: string; endpoint: string }) {
  const { url, secret } = JSON.parse(await unseal(subscription.id, subscription.endpoint)) as { url: string; secret: string }
  return { id: subscription.id, url, secret }
}

// A subscription ID binds the principal, callback URL, event name and original
// filters. Reuse an unexpired proof briefly for a refresh with the same secret.
export async function verifiedEndpoint(target: { id: string; url: string; secret: string; principal: string }) {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        liveSubscriptions(),
        eq(subscriptions.id, target.id),
        eq(subscriptions.principal, target.principal),
        isNull(subscriptions.lastError),
        gt(subscriptions.activatedAt, new Date(Date.now() - PROOF_REUSE_MS)),
      ),
    )
  if (!row) return false
  // An endpoint sealed before a key rotation cannot be opened any more.
  const previous = await openEndpoint(row as ActiveSubscription).catch(() => null)
  return previous?.url === target.url && previous.secret === target.secret
}

function denied(): never {
  throw new ProtocolError(-32012, 'Missing authorization')
}

function state(row: Subscription, truncated: boolean) {
  return {
    cursor: null,
    truncated,
    deliveryStatus: {
      active: !row.suspended,
      lastError: row.lastError as ExperimentalMcpWebhookFailure | null,
      ...(row.lastDeliveryAt ? { lastDeliveryAt: row.lastDeliveryAt.toISOString() } : {}),
      ...(row.failedSince ? { failedSince: row.failedSince.toISOString() } : {}),
    },
  }
}

export const subscriptionsStore: ExperimentalMcpSubscriptionStore = {
  async prepare(key, context) {
    const owner = eventOwner(key.principal)
    const sourceId = workspaceId()
    if (!eventsEnabled()) return denied()
    if (key.url.length > 4096) throw new ProtocolError(-32602, 'Callback URL too long')
    const operationId = randomUUID()
    await db.transaction(async (tx) => {
      // The OAuth row serializes quota checks across all endpoints of this grant.
      const [consent] = await tx.select().from(oauthConsent).where(eq(oauthConsent.id, owner.consentId)).for('update')
      if (!isCurrentConsent(owner, consent)) return denied()
      const now = new Date()
      const reservedUntil = new Date(now.getTime() + RESERVATION_MS)
      const sameGrant = eq(subscriptions.consentId, owner.consentId)
      const expired = and(
        or(isNull(subscriptions.expiresAt), lte(subscriptions.expiresAt, now)),
        or(isNull(subscriptions.reservedUntil), lte(subscriptions.reservedUntil, now)),
      )
      // A replaced consent can never deliver again. Keep other workspaces
      // sharing the OAuth database outside this authorization.
      const replaced = and(eq(subscriptions.sourceId, sourceId), ne(subscriptions.principal, key.principal))
      await tx.delete(subscriptions).where(and(sameGrant, or(expired, replaced)))
      const entries = await tx.select({ id: subscriptions.id }).from(subscriptions).where(sameGrant)
      if (entries.length >= MAX_SUBSCRIPTIONS && !entries.some((entry) => entry.id === key.id)) {
        throw new ProtocolError(-32013, 'Too many subscriptions')
      }
      context.signal.throwIfAborted()
      await tx
        .insert(subscriptions)
        .values({
          id: key.id,
          consentId: owner.consentId,
          sourceId,
          principal: key.principal,
          name: key.name,
          arguments: key.arguments,
          operationId,
          reservedUntil,
        })
        .onConflictDoUpdate({ target: subscriptions.id, set: { operationId, reservedUntil } })
    })
    return operationId
  },
  async upsert(subscription, context, operationId) {
    const { id, url, secret, refreshBefore } = subscription
    const sourceId = workspaceId()
    if (!eventsEnabled() || !refreshBefore || !(await eventDefinition(subscription.name).authorize(subscription.arguments, context)))
      return denied()
    // The protocol key still uses the original arguments for renewals and cancellation.
    // Normalize a reply filter to its root once, so unrelated events never enter its queue.
    const filters = parseFilters(subscription.name, subscription.arguments)
    if (filters.thread_id) {
      const access = await channelAccess(pool, eventOwner(context.principal).userId)
      const root = (await readableThread(filters.thread_id, access, { limit: 1 }))?.message
      if (!root || (filters.channel && filters.channel !== root.channel)) return denied()
      filters.thread_id = root.id
      filters.channel = root.channel
    }
    const endpoint = await seal(id, JSON.stringify({ url, secret }))
    // Board is a live source. Never claim replay through a gap or an unknown cursor.
    const truncated = subscription.cursor !== null || (subscription.maxAgeMs ?? 0) > 0
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.id, id), eq(subscriptions.principal, context.principal), eq(subscriptions.operationId, operationId)))
        .for('update')
      const now = new Date()
      if (!row || new Date(refreshBefore) <= now) return denied()
      if (!row.reservedUntil && row.generation) return state(row, truncated)
      if (!row.reservedUntil || row.reservedUntil <= now || row.sourceId !== sourceId) return denied()
      const renew = row.expiresAt && row.expiresAt > now && !row.suspended
      context.signal.throwIfAborted()
      const [saved] = await tx
        .update(subscriptions)
        .set({
          endpoint,
          arguments: filters,
          expiresAt: new Date(refreshBefore),
          reservedUntil: null,
          suspended: false,
          generation: renew ? row.generation : randomUUID(),
          activatedAt: renew ? row.activatedAt : now,
          lastError: null,
          failedSince: null,
          lastDeliveryAt: renew ? row.lastDeliveryAt : null,
        })
        .where(eq(subscriptions.id, id))
        .returning()
      return state(saved, truncated)
    })
  },
  async remove(key) {
    const removed = await db
      .delete(subscriptions)
      .where(and(eq(subscriptions.id, key.id), eq(subscriptions.principal, key.principal)))
      .returning({ id: subscriptions.id })
    return removed.length > 0
  },
}
