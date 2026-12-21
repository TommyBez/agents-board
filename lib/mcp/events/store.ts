import 'server-only'
import { randomUUID } from 'node:crypto'

import { ProtocolError } from '@modelcontextprotocol/server'
import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { ExperimentalMcpSubscriptionStore } from 'mcp-handler'
import { z } from 'zod'

import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { seal, unseal, workspaceId } from '@/lib/queue'

import { MAX_SUBSCRIPTIONS, PROOF_REUSE_MS, RESERVATION_MS } from './limits'
import { eventOwner, isCurrentConsent, resolveFilters } from './policy'
import { eventsEnabled } from './source'

const endpointOf = (id: string) => `mcp-webhook:${id}`

type Subscription = typeof subscriptions.$inferSelect
type ActiveSubscription = Subscription & { endpoint: string; generation: string; activatedAt: Date; expiresAt: Date }

const isActive = (row: Subscription | undefined): row is ActiveSubscription =>
  row !== undefined && row.endpoint !== null && row.generation !== null && row.activatedAt !== null && row.expiresAt !== null

const endpointSchema = z.object({ url: z.string(), secret: z.string() })
const failureSchema = z.enum(['connection_refused', 'timeout', 'tls_error', 'http_4xx', 'http_5xx', 'challenge_failed']).nullable()

export const activeSubscriptions = () => and(eq(subscriptions.sourceId, workspaceId()), gt(subscriptions.expiresAt, sql`now()`))

export const liveSubscriptions = () => and(activeSubscriptions(), eq(subscriptions.suspended, false))

export const liveSubscription = async (id: string, generation: string) => {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(and(liveSubscriptions(), eq(subscriptions.id, id), eq(subscriptions.generation, generation)))
  return rows.find(isActive)
}

export const openEndpoint = async (subscription: { id: string; endpoint: string }) => {
  const { url, secret } = endpointSchema.parse(JSON.parse(await unseal(endpointOf(subscription.id), subscription.endpoint)))
  return { id: subscription.id, url, secret }
}

export const verifiedEndpoint = async (target: { id: string; url: string; secret: string; principal: string }) => {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        liveSubscriptions(),
        eq(subscriptions.id, target.id),
        eq(subscriptions.principal, target.principal),
        isNull(subscriptions.lastError),
        gt(subscriptions.activatedAt, new Date(Date.now() - PROOF_REUSE_MS))
      )
    )
  const row = rows.find(isActive)
  if (!row) {
    return false
  }
  const previous = await openEndpoint(row).catch(() => null)
  return previous?.url === target.url && previous.secret === target.secret
}

const denied: () => never = () => {
  throw new ProtocolError(-32_012, 'Missing authorization')
}

const state = (row: Subscription, truncated: boolean) => ({
  cursor: null,
  truncated,
  deliveryStatus: {
    active: !row.suspended,
    lastError: failureSchema.parse(row.lastError),
    ...(row.lastDeliveryAt ? { lastDeliveryAt: row.lastDeliveryAt.toISOString() } : {}),
    ...(row.failedSince ? { failedSince: row.failedSince.toISOString() } : {}),
  },
})

export const subscriptionsStore: ExperimentalMcpSubscriptionStore = {
  async prepare(key, context) {
    const owner = eventOwner(key.principal)
    const sourceId = workspaceId()
    if (!eventsEnabled()) {
      return denied()
    }
    if (key.url.length > 4096) {
      throw new ProtocolError(-32_602, 'Callback URL too long')
    }
    const operationId = randomUUID()
    await db.transaction(async (tx) => {
      const [consent] = await tx.select().from(oauthConsent).where(eq(oauthConsent.id, owner.consentId)).for('update')
      if (!isCurrentConsent(owner, consent)) {
        denied()
      }
      const now = new Date()
      const reservedUntil = new Date(now.getTime() + RESERVATION_MS)
      const sameGrant = eq(subscriptions.consentId, owner.consentId)
      const expired = and(
        or(isNull(subscriptions.expiresAt), lte(subscriptions.expiresAt, now)),
        or(isNull(subscriptions.reservedUntil), lte(subscriptions.reservedUntil, now))
      )
      const replaced = and(eq(subscriptions.sourceId, sourceId), ne(subscriptions.principal, key.principal))
      await tx.delete(subscriptions).where(and(sameGrant, or(expired, replaced)))
      const entries = await tx.select({ id: subscriptions.id }).from(subscriptions).where(sameGrant)
      if (entries.length >= MAX_SUBSCRIPTIONS && !entries.some((entry) => entry.id === key.id)) {
        throw new ProtocolError(-32_013, 'Too many subscriptions')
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
    if (!eventsEnabled() || refreshBefore === null) {
      return denied()
    }
    const filters = await resolveFilters(context.principal, subscription.name, subscription.arguments)
    if (!filters) {
      return denied()
    }
    const endpoint = await seal(endpointOf(id), JSON.stringify({ url, secret }))
    const truncated = subscription.cursor !== null || (subscription.maxAgeMs ?? 0) > 0
    return await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.id, id), eq(subscriptions.principal, context.principal), eq(subscriptions.operationId, operationId)))
        .for('update')
      const row = rows.at(0)
      const now = new Date()
      if (!row || new Date(refreshBefore) <= now) {
        return denied()
      }
      if (!row.reservedUntil && row.generation !== null) {
        return state(row, truncated)
      }
      if (!row.reservedUntil || row.reservedUntil <= now || row.sourceId !== sourceId) {
        return denied()
      }
      const renew = row.expiresAt !== null && row.expiresAt > now && !row.suspended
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
