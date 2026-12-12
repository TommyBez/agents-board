import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { ExperimentalMcpEventDeliveryError, experimental_validateMcpEventDelivery, type ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { FINAL_STATUSES, MAX_DELIVERY_ATTEMPTS } from './limits'
import { eventDefinition } from './policy'
import { decodeJob } from './queue'
import { eventsEnabled, workspaceId } from './source'
import { liveSubscription, liveSubscriptions, openEndpoint } from './store'
import { failureOf, postPublic, signedPost, type WebhookTransport } from './webhook'

export async function dispatch(payload: string, attempt: number, transport: WebhookTransport = postPublic) {
  const job = await decodeJob(payload)
  if (!eventsEnabled() || job.sourceId !== workspaceId()) return
  const { id, generation, subscriptionId, notice } = job
  const stored = await liveSubscription(subscriptionId, generation)
  if (stored?.name !== notice.name) return
  try {
    await experimental_validateMcpEventDelivery({
      event: eventDefinition(notice.name, notice),
      payload: notice.data,
      subscription: {
        principal: stored.principal,
        name: stored.name,
        arguments: stored.arguments,
        refreshBefore: stored.expiresAt.toISOString(),
      },
    })
  } catch (error) {
    // A wildcard subscription remains useful even when one channel is now private.
    if (error instanceof ExperimentalMcpEventDeliveryError) return
    throw error
  }

  // A cancellation, an expiry or a key rotation may have won while authorizing the event.
  const current = await liveSubscription(subscriptionId, generation)
  if (!current) return
  const target = await openEndpoint(current)
  const sameTarget = and(
    liveSubscriptions(),
    eq(subscriptions.id, subscriptionId),
    eq(subscriptions.generation, generation),
    eq(subscriptions.endpoint, current.endpoint),
  )
  let failure: ExperimentalMcpWebhookFailure | null = null
  let final = false
  try {
    const response = await signedPost(target, notice, id, transport)
    if (!response.ok) {
      final = FINAL_STATUSES.includes(response.status)
      failure = response.status >= 500 ? 'http_5xx' : 'http_4xx'
    }
  } catch (error) {
    failure = failureOf(error)
  }
  if (!failure) {
    await db
      .update(subscriptions)
      .set({ lastDeliveryAt: new Date(), lastError: null, failedSince: null })
      .where(sameTarget)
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
  if (!final && !exhausted) throw new Error('Event receiver unavailable')
}

export function retryDelivery(_error: unknown, { deliveryCount }: { deliveryCount: number }) {
  return deliveryCount >= MAX_DELIVERY_ATTEMPTS ? { acknowledge: true as const } : { afterSeconds: Math.min(300, 2 ** deliveryCount) }
}
