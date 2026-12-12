import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { ExperimentalMcpEventDeliveryError, experimental_validateMcpEventDelivery, type ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { currentOwner, messagePosted } from './policy'
import { decodeJob, type Publish } from './queue'
import { routePost } from './receive'
import { activeSourceId } from './source'
import { liveSubscriptions, openEndpoint } from './store'
import { failureOf, postPublic, signedPost, type WebhookTransport } from './webhook'

const MAX_ATTEMPTS = 9

export async function dispatch(payload: string, attempt: number, transport: WebhookTransport = postPublic, publish?: Publish) {
  const job = await decodeJob(payload)
  if (job.kind === 'board') return routePost(job, publish)
  const { id, generation, sourceId, subscriptionId, notice } = job
  const live = and(liveSubscriptions(sourceId), eq(subscriptions.id, subscriptionId), eq(subscriptions.generation, generation))
  const [stored] = await db.select().from(subscriptions).where(live)
  if (!stored?.expiresAt) return
  const terminated = 'type' in notice && notice.type === 'terminated'
  if (!terminated && sourceId !== (await activeSourceId())) return

  if ('data' in notice) {
    try {
      await experimental_validateMcpEventDelivery({
        event: messagePosted(notice.data),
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
  } else if (!(await currentOwner(stored.principal))) return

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
      .set({ lastDeliveryAt: new Date(), lastError: null, failedSince: null, suspended: terminated })
      .where(sameTarget)
    return
  }
  const exhausted = attempt >= MAX_ATTEMPTS
  await db
    .update(subscriptions)
    .set({
      lastError: failure,
      failedSince: sql`coalesce(${subscriptions.failedSince}, now())`,
      ...(exhausted || (terminated && permanent) ? { suspended: true } : {}),
    })
    .where(sameTarget)
  if (!permanent && !exhausted) throw new Error('Event receiver unavailable')
}

export function retryDelivery(_error: unknown, { deliveryCount }: { deliveryCount: number }) {
  return deliveryCount >= MAX_ATTEMPTS ? { acknowledge: true as const } : { afterSeconds: Math.min(300, 2 ** deliveryCount) }
}
