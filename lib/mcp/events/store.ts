import 'server-only'
import { randomUUID } from 'node:crypto'

import { ProtocolError } from '@modelcontextprotocol/server'
import { and, eq, getTableColumns, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { ExperimentalMcpSubscriptionStore } from 'mcp-handler'
import { z } from 'zod'

import { channelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { seal, unseal, workspaceId } from '@/lib/queue'

import { parseFilters } from './contract'
import { eventOwner, isCurrentConsent, resolveFilters } from './policy'

const MAX_SUBSCRIPTIONS = 32
const RESERVATION_MS = 30_000
const PROOF_REUSE_MS = 60 * 60 * 1000

const endpointOf = (id: string) => `mcp-webhook:${id}`

type Subscription = typeof subscriptions.$inferSelect

const isActive = (row: Subscription): row is Subscription & { endpoint: string } => row.endpoint !== null

const endpointSchema = z.object({ url: z.string(), secret: z.string() })
const failureSchema = z.enum(['connection_refused', 'timeout', 'tls_error', 'http_4xx', 'http_5xx', 'challenge_failed']).nullable()

const activeSubscriptions = () => and(eq(subscriptions.sourceId, workspaceId()), gt(subscriptions.expiresAt, sql`now()`))

export const liveSubscriptions = () => and(activeSubscriptions(), eq(subscriptions.suspended, false))

export const liveSubscription = async (id: string, ...conditions: SQL[]) => {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(and(liveSubscriptions(), eq(subscriptions.id, id), ...conditions))
  return rows.find(isActive)
}

export const openEndpoint = async (subscription: { id: string; endpoint: string }) => {
  const { url, secret } = endpointSchema.parse(JSON.parse(await unseal(endpointOf(subscription.id), subscription.endpoint)))
  return { id: subscription.id, url, secret }
}

export const verifiedEndpoint = async ({ id, url, secret, principal }: { id: string; url: string; secret: string; principal: string }) => {
  const proven = gt(subscriptions.activatedAt, new Date(Date.now() - PROOF_REUSE_MS))
  const row = await liveSubscription(id, eq(subscriptions.principal, principal), isNull(subscriptions.lastError), proven)
  const previous = row && (await openEndpoint(row).catch(() => null))
  return previous?.url === url && previous.secret === secret
}

const demandAccess: (condition: boolean) => asserts condition = (condition) => {
  if (!condition) {
    throw new ProtocolError(-32_012, 'Missing authorization')
  }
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
    if (key.url.length > 4096) {
      throw new ProtocolError(-32_602, 'Callback URL too long')
    }
    const operationId = randomUUID()
    await db.transaction(async (tx) => {
      const [consent] = await tx
        .select({ consentId: oauthConsent.id, authorizedAt: oauthConsent.updatedAt })
        .from(oauthConsent)
        .where(eq(oauthConsent.id, owner.consentId))
        .for('update')
      demandAccess(isCurrentConsent(owner, consent))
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
    demandAccess(refreshBefore !== null)
    const filters = await resolveFilters(context.principal, subscription.name, subscription.arguments)
    demandAccess(filters !== null)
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
      demandAccess(row !== undefined && new Date(refreshBefore) > now)
      if (!row.reservedUntil && row.generation !== null) {
        return state(row, truncated)
      }
      demandAccess(row.reservedUntil !== null && row.reservedUntil > now && row.sourceId === sourceId)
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
    const { rowCount } = await db.delete(subscriptions).where(and(eq(subscriptions.id, key.id), eq(subscriptions.principal, key.principal)))
    return rowCount === 1
  },
}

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
