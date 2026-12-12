import 'server-only'
import { createHmac, randomUUID } from 'node:crypto'
import { ProtocolError } from '@modelcontextprotocol/server'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { ExperimentalMcpSubscriptionStore, ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import { mcpEventSource, mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { eventFilters, eventOwner, messagePosted } from './policy'
import { activeSourceId } from './source'

export type Subscription = typeof subscriptions.$inferSelect
const MAX_SUBSCRIPTIONS = 32
const RESERVATION_MS = 30_000

export function encryptionKey(id: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('Missing encryption key')
  return createHmac('sha256', secret).update('bacheca:mcp-webhook:v1:').update(id).digest('hex')
}

export async function openEndpoint(subscription: Subscription) {
  if (!subscription.endpoint) throw new Error('Unverified endpoint')
  const json = await symmetricDecrypt({ key: encryptionKey(subscription.id), data: subscription.endpoint })
  const { url, secret } = JSON.parse(json) as { url: string; secret: string }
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
        eq(subscriptions.id, target.id),
        eq(subscriptions.principal, target.principal),
        eq(subscriptions.suspended, false),
        isNull(subscriptions.lastError),
        gt(subscriptions.expiresAt, new Date()),
        gt(subscriptions.activatedAt, new Date(Date.now() - 3_600_000)),
      ),
    )
  if (!row?.endpoint) return false
  const previous = await openEndpoint(row).catch(() => null)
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
    const sourceId = await activeSourceId()
    if (!sourceId) return denied()
    if (key.url.length > 4096) throw new ProtocolError(-32602, 'Callback URL too long')
    const operationId = randomUUID()
    await db.transaction(async (tx) => {
      // The OAuth row serializes quota checks across all endpoints of this grant.
      const [grant] = await tx.select().from(oauthConsent).where(eq(oauthConsent.id, owner.consentId)).for('update')
      if (!grant || grant.updatedAt.getTime() !== owner.authorizedAt) return denied()
      const [source] = await tx
        .select({ id: mcpEventSource.subscriptionId })
        .from(mcpEventSource)
        .where(and(eq(mcpEventSource.key, owner.workspace), eq(mcpEventSource.status, 'active')))
        .for('share')
      if (source?.id !== sourceId) return denied()
      const now = new Date()
      const reservedUntil = new Date(now.getTime() + RESERVATION_MS)
      const sameGrant = eq(subscriptions.consentId, owner.consentId)
      const expired = and(
        or(isNull(subscriptions.expiresAt), lte(subscriptions.expiresAt, now)),
        or(isNull(subscriptions.reservedUntil), lte(subscriptions.reservedUntil, now)),
      )
      // Replaced sources and earlier authorizations can never deliver again.
      // Keep other workspaces that happen to share the same OAuth database.
      const replaced = and(
        sql`(${subscriptions.principal}::jsonb->>'workspace') = ${owner.workspace}`,
        or(ne(subscriptions.sourceId, sourceId), ne(subscriptions.principal, key.principal)),
      )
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
    const sourceId = await activeSourceId()
    if (!sourceId || !refreshBefore || !(await messagePosted().authorize(subscription.arguments, context))) return denied()
    // The protocol key still uses the original arguments for renewals and cancellation.
    // Normalize a reply filter to its root once, so unrelated events never enter its queue.
    const filters = eventFilters.parse(subscription.arguments)
    if (filters.thread_id) {
      const root = await readableRoot(filters.thread_id, eventOwner(context.principal).userId)
      if (!root || (filters.channel && filters.channel !== root.channel)) return denied()
      filters.thread_id = root.id
      filters.channel = root.channel
    }
    const endpoint = await symmetricEncrypt({ key: encryptionKey(id), data: JSON.stringify({ url, secret }) })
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

export function liveSubscriptions(sourceId: string) {
  return and(eq(subscriptions.sourceId, sourceId), eq(subscriptions.suspended, false), gt(subscriptions.expiresAt, new Date()))
}
