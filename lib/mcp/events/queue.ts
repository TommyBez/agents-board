import 'server-only'
import type { BoardEventView } from '@vercel/board'
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm'
import { z } from 'zod'

import { pages } from '@/lib/board/pages'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelMembership } from '@/lib/channels/visibility'
import { grantedConnection } from '@/lib/connections/live'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { BOARD_EVENT_TOPIC, MAX_ATTEMPTS, seal, sendAll, unseal, workspaceId } from '@/lib/queue'

import { MESSAGE_POSTED, noticeSchema, prefilter, TASK_CHANGED, taskChange } from './contract'
import type { Notice } from './contract'
import { eventsEnabled, resolveFilters } from './policy'
import { liveSubscription, liveSubscriptions, openEndpoint } from './store'
import { postPublic, signedPost } from './webhook'
import type { WebhookTransport } from './webhook'

const PURPOSE = 'mcp-event'
const RECIPIENT_PAGE = 100
const FINAL_STATUSES = new Set([410, 413])

const deliverySchema = z.object({
  id: z.string(),
  subscriptionId: z.string(),
  generation: z.string(),
  notice: noticeSchema,
})

export const decodeJob = async (payload: string) => deliverySchema.parse(JSON.parse(await unseal(PURPOSE, payload)))

const noticeFor = (event: BoardEventView): Notice | null => {
  const { message, type } = event
  if (!message || message.deleted || !CHANNEL_PATTERN.test(message.channel)) {
    return null
  }
  const digest = digestOf([workspaceId(), type, message.id, type === 'message.posted' ? null : event.cursor])
  const common = {
    change_id: `evt_${digest}`,
    message_id: message.id,
    thread_id: message.re ?? message.id,
    channel_name: message.channel,
    created_at: Date.parse(event.createdAt),
  }
  const envelope = { eventId: common.change_id, timestamp: new Date(common.created_at).toISOString(), cursor: null }
  if (type === 'message.posted') {
    return { ...envelope, name: MESSAGE_POSTED, data: { ...common, is_root: message.re === null } }
  }
  const kind = taskChange.safeParse(type)
  return kind.success && message.task
    ? { ...envelope, name: TASK_CHANGED, data: { ...common, kind: kind.data, state: message.task.state } }
    : null
}

export const publishBoardEvent = async (event: BoardEventView) => {
  const notice = eventsEnabled() ? noticeFor(event) : null
  if (!notice) {
    return
  }
  const recipientPages = pages(async (after = '') => {
    const items = await db
      .select({ id: subscriptions.id, generation: sql<string>`${subscriptions.generation}` })
      .from(subscriptions)
      .innerJoin(grantedConnection, and(grantedConnection.live, eq(grantedConnection.consentId, subscriptions.consentId)))
      .innerJoin(
        channelMembership,
        and(eq(channelMembership.userId, grantedConnection.userId), eq(channelMembership.organizationId, grantedConnection.organizationId))
      )
      .where(
        and(
          liveSubscriptions(),
          eq(channelMembership.path, notice.data.channel_name),
          inArray(channelMembership.visibility, ['public', 'private']),
          gt(subscriptions.id, after),
          eq(subscriptions.name, notice.name),
          lte(subscriptions.activatedAt, new Date(notice.data.created_at)),
          prefilter(notice)
        )
      )
      .orderBy(subscriptions.id)
      .limit(RECIPIENT_PAGE)
    return { items, next: items.at(RECIPIENT_PAGE - 1)?.id ?? null }
  })
  for await (const { items: recipients } of recipientPages) {
    const batch = await Promise.all(
      recipients.map(async ({ id: subscriptionId, generation }) => {
        const id = digestOf([workspaceId(), subscriptionId, generation, notice.eventId])
        return { payload: await seal(PURPOSE, JSON.stringify({ id, subscriptionId, generation, notice })), idempotencyKey: id }
      })
    )
    await sendAll(BOARD_EVENT_TOPIC, batch)
  }
}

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
