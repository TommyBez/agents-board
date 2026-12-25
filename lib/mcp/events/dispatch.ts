import 'server-only'
import { and, eq, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { workspaceId } from '@/lib/queue'

import { mayDeliver } from './policy'
import { decodeJob } from './queue'
import { eventsEnabled } from './source'
import { liveSubscription, liveSubscriptions, openEndpoint } from './store'
import { postPublic, signedPost } from './webhook'
import type { WebhookTransport } from './webhook'

export const MAX_DELIVERY_ATTEMPTS = 9
const FINAL_STATUSES = new Set([410, 413])

export const dispatch = async (payload: string, attempt: number, transport: WebhookTransport = postPublic) => {
  const job = await decodeJob(payload)
  if (!eventsEnabled() || job.sourceId !== workspaceId()) {
    return
  }
  const { id, generation, subscriptionId, notice } = job
  const sameGeneration = eq(subscriptions.generation, generation)
  const stored = await liveSubscription(subscriptionId, sameGeneration)
  if (stored?.name !== notice.name || !(await mayDeliver(stored.principal, stored.arguments, notice))) {
    return
  }
  const current = await liveSubscription(subscriptionId, sameGeneration)
  if (!current) {
    return
  }
  const target = await openEndpoint(current)
  const { endpoint } = current
  const sameTarget = and(liveSubscriptions(), eq(subscriptions.id, subscriptionId), sameGeneration, eq(subscriptions.endpoint, endpoint))
  const { response, failure = 'http_4xx' } = await signedPost(target, notice, id, transport)
  if (response?.ok === true) {
    await db.update(subscriptions).set({ lastDeliveryAt: new Date(), lastError: null, failedSince: null }).where(sameTarget)
    return
  }
  const exhausted = attempt >= MAX_DELIVERY_ATTEMPTS
  await db
    .update(subscriptions)
    .set({
      lastError: failure,
      failedSince: sql`coalesce(${subscriptions.failedSince}, now())`,
      ...(exhausted ? { suspended: true } : {}),
    })
    .where(sameTarget)
  if (!exhausted && !FINAL_STATUSES.has(response?.status ?? 0)) {
    throw new Error('Event receiver unavailable')
  }
}
