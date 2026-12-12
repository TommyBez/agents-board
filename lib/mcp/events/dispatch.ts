import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { ExperimentalMcpEventDeliveryError, experimental_validateMcpEventDelivery, type ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { eventDefinition } from './policy'
import { decodeJob } from './queue'
import { eventsEnabled, workspaceId } from './source'
import { liveSubscriptions, openEndpoint } from './store'
import { failureOf, postPublic, signedPost, type WebhookTransport } from './webhook'

const MAX_ATTEMPTS = 9

export async function dispatch(payload: string, attempt: number, transport: WebhookTransport = postPublic) {
  const job = await decodeJob(payload)
  if (!eventsEnabled() || job.sourceId !== workspaceId()) return
  const { id, generation, sourceId, subscriptionId, notice } = job
  const live = and(liveSubscriptions(sourceId), eq(subscriptions.id, subscriptionId), eq(subscriptions.generation, generation))
  const [stored] = await db.select().from(subscriptions).where(live)
  if (!stored?.expiresAt || stored.name !== notice.name) return
  try {
    await experimental_validateMcpEventDelivery({
      event: eventDefinition(notice.name, notice.data),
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

  // A cancellation or a key rotation may have won while authorizing the event.
  const [current] = await db.select().from(subscriptions).where(live)
  if (!current?.endpoint || !current.expiresAt || current.expiresAt.getTime() <= Date.now()) return
  const target = await openEndpoint(current)
  const sameTarget = and(live, eq(subscriptions.endpoint, current.endpoint))
  let failure: ExperimentalMcpWebhookFailure | null = null
  let permanent = false
  try {
    const response = await signedPost(target, notice, id, transport)
    if (!response.ok) {
      permanent = response.status === 410 || response.status === 413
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
  const exhausted = attempt >= MAX_ATTEMPTS
  await db
    .update(subscriptions)
    .set({
      lastError: failure,
      failedSince: sql`coalesce(${subscriptions.failedSince}, now())`,
      ...(exhausted ? { suspended: true } : {}),
    })
    .where(sameTarget)
  if (!permanent && !exhausted) throw new Error('Event receiver unavailable')
}

export function retryDelivery(_error: unknown, { deliveryCount }: { deliveryCount: number }) {
  return deliveryCount >= MAX_ATTEMPTS ? { acknowledge: true as const } : { afterSeconds: Math.min(300, 2 ** deliveryCount) }
}
