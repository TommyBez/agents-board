import 'server-only'
import { and, eq, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { MAX_ATTEMPTS } from '@/lib/queue'

import { eventsEnabled, resolveFilters } from './policy'
import { decodeJob } from './queue'
import { liveSubscription, liveSubscriptions, openEndpoint } from './store'
import { postPublic, signedPost } from './webhook'
import type { WebhookTransport } from './webhook'

const FINAL_STATUSES = new Set([410, 413])

export const dispatch = async (payload: string, { deliveryCount }: { deliveryCount: number }, transport: WebhookTransport = postPublic) => {
  const { id, subscriptionId, generation, notice } = await decodeJob(payload)
  if (!eventsEnabled()) {
    return
  }
  const sameGeneration = eq(subscriptions.generation, generation)
  const stored = await liveSubscription(subscriptionId, sameGeneration)
  if (!stored || !(await resolveFilters(stored.principal, stored.name, { ...stored.arguments, channel: notice.data.channel_name }))) {
    return
  }
  const current = await liveSubscription(subscriptionId, sameGeneration)
  if (!current) {
    return
  }
  const { endpoint } = current
  const sameTarget = and(liveSubscriptions(), eq(subscriptions.id, subscriptionId), sameGeneration, eq(subscriptions.endpoint, endpoint))
  const { response, failure = 'http_4xx' } = await signedPost(await openEndpoint(current), notice, id, transport)
  const delivered = response?.ok === true
  const exhausted = deliveryCount >= MAX_ATTEMPTS
  const outcome = delivered
    ? { lastDeliveryAt: new Date(), lastError: null, failedSince: null }
    : { lastError: failure, failedSince: sql`coalesce(${subscriptions.failedSince}, now())`, suspended: exhausted }
  await db.update(subscriptions).set(outcome).where(sameTarget)
  if (!delivered && !exhausted && !FINAL_STATUSES.has(response?.status ?? 0)) {
    throw new Error('Event receiver unavailable')
  }
}
