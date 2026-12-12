import 'server-only'
import { createHash } from 'node:crypto'
import { Queue } from '@vercel/queue'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import type { MessagePointer } from './policy'
import { MESSAGE_POSTED } from './source'
import { encryptionKey, liveSubscriptions } from './store'

export const TOPIC = 'bacheca-board-event'
export const eventQueue = new Queue({ routing: 'follow', ...(!process.env.VERCEL_REGION && { region: 'iad1' }) })

type Notice =
  | { eventId: string; name: typeof MESSAGE_POSTED; timestamp: string; data: MessagePointer; cursor: null }
  | { type: 'gap'; cursor: string; truncated: true }
  | { type: 'terminated'; error: { code: number; message: string } }

export interface BoardNotice {
  kind: 'board'
  sourceId: string
  deliveryId: string
  pointer: MessagePointer
}

interface Delivery {
  kind: 'webhook'
  id: string
  sourceId: string
  subscriptionId: string
  generation: string
  notice: Notice
}
type Batch = { payload: string; idempotencyKey: string }[]
export type Publish = (topic: string, batch: Batch) => Promise<{ status: string }[]>

async function enqueue(topic: string, batch: Batch) {
  // A single incoming post needs one send. The CLI broker also serves the
  // single-message endpoint for local development.
  if (batch.length === 1 || (process.env.NODE_ENV === 'development' && process.env.VERCEL_QUEUE_BASE_URL)) {
    return Promise.all(
      batch.map(async ({ payload, idempotencyKey }) => {
        const result = await eventQueue.send(topic, payload, { idempotencyKey })
        return { status: result.messageId === null ? 'deferred' : 'sent' }
      }),
    )
  }
  return eventQueue.sendBatch(topic, batch)
}

async function queued(job: BoardNotice | Delivery, idempotencyKey: string) {
  // Authenticate jobs and keep channel names out of Queue diagnostics.
  const payload = await symmetricEncrypt({ key: encryptionKey(TOPIC), data: JSON.stringify(job) })
  return { payload, idempotencyKey }
}

async function submit(batch: Batch, publish: Publish) {
  const results = await publish(TOPIC, batch)
  if (results.length !== batch.length || results.some((result) => result.status === 'failed'))
    throw new Error('Incomplete event delivery batch')
}

function postFilters(pointer: MessagePointer) {
  const filters = subscriptions.arguments
  return and(
    lte(subscriptions.activatedAt, new Date(pointer.created_at)),
    sql`(${filters}->>'channel' is null or ${filters}->>'channel' = ${pointer.channel_name})`,
    !pointer.is_root ? sql`${filters}->>'roots_only' is distinct from 'true'` : undefined,
  )
}

export async function acceptPost(sourceId: string, deliveryId: string, pointer: MessagePointer, publish: Publish = enqueue) {
  // The upstream subscription covers the Board. Avoid a Queue write and Board
  // read when no client follows this channel or this kind of message.
  const [recipient] = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(and(liveSubscriptions(sourceId), postFilters(pointer)))
    .limit(1)
  if (!recipient) return
  const key = createHash('sha256')
    .update(JSON.stringify([TOPIC, sourceId, pointer.change_id]))
    .digest('hex')
  await submit([await queued({ kind: 'board', sourceId, deliveryId, pointer }, key)], publish)
}

export async function decodeJob(payload: string): Promise<BoardNotice | Delivery> {
  const data = await symmetricDecrypt({ key: encryptionKey(TOPIC), data: payload })
  return JSON.parse(data)
}

// Replaying a partially accepted batch is safe. Connect retries get the same
// Queue key and clients get the same eventId on all attempts of a delivery.
export async function distribute(sourceId: string, deliveryId: string, notice: Notice, publish: Publish = enqueue) {
  const pointer = 'data' in notice ? notice.data : null
  const occurrence = 'eventId' in notice ? notice.eventId : deliveryId
  const filters = subscriptions.arguments
  let after = ''
  for (;;) {
    const recipients = await db
      .select({ id: subscriptions.id, generation: subscriptions.generation })
      .from(subscriptions)
      .where(
        and(
          liveSubscriptions(sourceId),
          gt(subscriptions.id, after),
          pointer ? postFilters(pointer) : undefined,
          pointer ? sql`(${filters}->>'thread_id' is null or ${filters}->>'thread_id' = ${pointer.thread_id})` : undefined,
        ),
      )
      .orderBy(subscriptions.id)
      .limit(100)
    if (!recipients.length) return
    const batch = await Promise.all(
      recipients.map(async (recipient) => {
        if (!recipient.generation) throw new Error('Unverified subscription')
        const id = createHash('sha256')
          .update(JSON.stringify([sourceId, recipient.id, recipient.generation, occurrence]))
          .digest('hex')
        return queued({ kind: 'webhook', id, sourceId, subscriptionId: recipient.id, generation: recipient.generation, notice }, id)
      }),
    )
    await submit(batch, publish)
    if (recipients.length < 100) return
    after = recipients.at(-1)!.id
  }
}

export function terminateSource(sourceId: string, publish?: Publish) {
  return distribute(
    sourceId,
    `stop:${sourceId}`,
    {
      type: 'terminated',
      error: { code: -32011, message: 'Board event stream ended. Use wait_for_activity or reconnect.' },
    },
    publish,
  )
}
