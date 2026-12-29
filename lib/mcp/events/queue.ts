import 'server-only'
import { createHash } from 'node:crypto'

import type { BoardEventView, MessageView } from '@vercel/board'
import { and, eq, exists, gt, lte, sql } from 'drizzle-orm'
import { z } from 'zod'

import { pages } from '@/lib/board/pages'
import { channelAt, channelMembership } from '@/lib/channels/visibility'
import { grantedConnection } from '@/lib/connections/live'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { BOARD_EVENT_TOPIC, seal, sendAll, unseal, workspaceId } from '@/lib/queue'

import { MESSAGE_POSTED, postPointer, prefilter, TASK_CHANGED, taskChange, taskPointer } from './contract'
import { eventsEnabled } from './source'
import { liveSubscriptions } from './store'

const PURPOSE = 'mcp-event'
const RECIPIENT_PAGE = 100

const envelopeFields = { eventId: z.string(), timestamp: z.string(), cursor: z.null() }
const noticeSchema = z.discriminatedUnion('name', [
  z.object({ ...envelopeFields, name: z.literal(MESSAGE_POSTED), data: postPointer }),
  z.object({ ...envelopeFields, name: z.literal(TASK_CHANGED), data: taskPointer }),
])
type Notice = z.infer<typeof noticeSchema>

const deliverySchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  subscriptionId: z.string(),
  generation: z.string(),
  notice: noticeSchema,
})
type Delivery = z.infer<typeof deliverySchema>

export const decodeJob = async (payload: string): Promise<Delivery> => deliverySchema.parse(JSON.parse(await unseal(PURPOSE, payload)))

const noticeFor = (
  { type, cursor, createdAt }: BoardEventView,
  message: MessageView,
  channel: { name: string; space: string }
): Notice | null => {
  const hash = createHash('sha256')
    .update(JSON.stringify([workspaceId(), type, message.id, type === 'message.posted' ? null : cursor]))
    .digest('hex')
  const common = {
    change_id: `evt_${hash}`,
    space: channel.space,
    message_id: message.id,
    thread_id: message.re ?? message.id,
    channel_name: channel.name,
    created_at: Date.parse(createdAt),
  }
  const envelope = { eventId: common.change_id, timestamp: new Date(common.created_at).toISOString(), cursor: null }
  if (type === 'message.posted') {
    return { ...envelope, name: MESSAGE_POSTED, data: { ...common, is_root: message.re === null } }
  }
  const kind = taskChange.safeParse(type)
  if (!kind.success || !message.task) {
    return null
  }
  return { ...envelope, name: TASK_CHANGED, data: { ...common, kind: kind.data, state: message.task.state } }
}

export const publishBoardEvent = async (event: BoardEventView) => {
  const { message } = event
  if (!eventsEnabled() || !message || message.deleted) {
    return
  }
  const channel = await channelAt(db, message.channel)
  const notice = channel && noticeFor(event, message, channel)
  if (notice) {
    await distribute(notice, message.channel)
  }
}

const distribute = async (notice: Notice, path: string) => {
  const sourceId = workspaceId()
  const pointer = notice.data
  const readsChannel = exists(
    db
      .select({ consentId: grantedConnection.consentId })
      .from(grantedConnection)
      .innerJoin(
        channelMembership,
        and(eq(channelMembership.userId, grantedConnection.userId), eq(channelMembership.organizationId, grantedConnection.organizationId))
      )
      .where(and(grantedConnection.live, eq(grantedConnection.consentId, subscriptions.consentId), eq(channelMembership.path, path)))
  )
  const recipientPages = pages(async (after = '') => {
    const items = await db
      .select({ id: subscriptions.id, generation: sql<string>`${subscriptions.generation}` })
      .from(subscriptions)
      .where(
        and(
          liveSubscriptions(),
          readsChannel,
          gt(subscriptions.id, after),
          eq(subscriptions.name, notice.name),
          lte(subscriptions.activatedAt, new Date(pointer.created_at)),
          prefilter(notice)
        )
      )
      .orderBy(subscriptions.id)
      .limit(RECIPIENT_PAGE)
    return { items, cursor: items.length < RECIPIENT_PAGE ? null : items.at(-1)?.id }
  })
  for await (const { items: recipients } of recipientPages) {
    if (!recipients.length) {
      return
    }
    const batch = await Promise.all(
      recipients.map(async ({ id: subscriptionId, generation }) => {
        const id = createHash('sha256')
          .update(JSON.stringify([sourceId, subscriptionId, generation, notice.eventId]))
          .digest('hex')
        const job: Delivery = { id, sourceId, subscriptionId, generation, notice }
        return { payload: await seal(PURPOSE, JSON.stringify(job)), idempotencyKey: id }
      })
    )
    await sendAll(BOARD_EVENT_TOPIC, batch)
  }
}
