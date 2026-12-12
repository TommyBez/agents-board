import 'server-only'
import { createHash } from 'node:crypto'
import { Queue } from '@vercel/queue'
import type { BoardEventView } from '@vercel/board'
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelReaders } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import { MESSAGE_POSTED, prefilter, TASK_CHANGED, taskChange, type PointerNotice } from './contract'
import { seal, unseal } from './crypto'
import { eventsEnabled, localQueueBroker, workspaceId } from './source'
import { liveSubscriptions } from './store'

const TOPIC = 'bacheca-board-event'
export const eventQueue = new Queue({ routing: 'follow', ...(!process.env.VERCEL_REGION && { region: 'iad1' }) })

type Notice = PointerNotice & { eventId: string; timestamp: string; cursor: null }

interface Delivery {
  id: string
  sourceId: string
  subscriptionId: string
  generation: string
  notice: Notice
}
type Batch = { payload: string; idempotencyKey: string }[]
export type Publish = (topic: string, batch: Batch) => Promise<{ status: string }[]>

async function enqueue(topic: string, batch: Batch) {
  // The local CLI broker serves only the single-message endpoint.
  if (batch.length === 1 || localQueueBroker()) {
    return Promise.all(
      batch.map(async ({ payload, idempotencyKey }) => {
        const result = await eventQueue.send(topic, payload, { idempotencyKey })
        return { status: result.messageId === null ? 'deferred' : 'sent' }
      }),
    )
  }
  return eventQueue.sendBatch(topic, batch)
}

async function queued(job: Delivery, idempotencyKey: string) {
  // Authenticate jobs and keep channel names out of Queue diagnostics.
  const payload = await seal(TOPIC, JSON.stringify(job))
  return { payload, idempotencyKey }
}

async function submit(batch: Batch, publish: Publish) {
  const results = await publish(TOPIC, batch)
  if (results.length !== batch.length || results.some((result) => result.status === 'failed'))
    throw new Error('Incomplete event delivery batch')
}

export async function decodeJob(payload: string): Promise<Delivery> {
  return JSON.parse(await unseal(TOPIC, payload))
}

// A watcher receives the full Board message. Only a pointer can cross the queue
// boundary. The native cursor identifies a change, never a client replay position.
function noticeFor(event: BoardEventView): Notice | null {
  const { message, type } = event
  if (!message || message.deleted || !CHANNEL_PATTERN.test(message.channel)) return null
  const hash = createHash('sha256')
    .update(JSON.stringify([workspaceId(), type, message.id, type === 'message.posted' ? null : event.cursor]))
    .digest('hex')
  const common = {
    change_id: `evt_${hash}`,
    message_id: message.id,
    thread_id: message.re ?? message.id,
    channel_name: message.channel,
    created_at: Date.parse(event.createdAt),
  }
  const envelope = { eventId: common.change_id, timestamp: new Date(common.created_at).toISOString(), cursor: null }
  if (type === 'message.posted') return { ...envelope, name: MESSAGE_POSTED, data: { ...common, is_root: !message.re } }
  const kind = taskChange.safeParse(type)
  if (!kind.success || !message.task) return null
  return { ...envelope, name: TASK_CHANGED, data: { ...common, kind: kind.data, state: message.task.state } }
}

export async function publishBoardEvent(event: BoardEventView, publish: Publish = enqueue) {
  if (!eventsEnabled()) return
  const notice = noticeFor(event)
  if (notice) await distribute(notice, publish)
}

// Board supplies the canonical root in message.re. Filter before queueing
// and recheck all permissions at delivery. An unmatched event costs no send.
async function distribute(notice: Notice, publish: Publish) {
  const sourceId = workspaceId()
  const pointer = notice.data
  // A wildcard must not fan out private activity to every app on the Board.
  const readers = await channelReaders(pool, pointer.channel_name)
  if (readers !== 'everyone' && !readers.size) return
  let after = ''
  for (;;) {
    const recipients = await db
      .select({ id: subscriptions.id, generation: sql<string>`${subscriptions.generation}` })
      .from(subscriptions)
      .innerJoin(oauthConsent, eq(subscriptions.consentId, oauthConsent.id))
      .where(
        and(
          liveSubscriptions(sourceId),
          readers === 'everyone' ? undefined : inArray(oauthConsent.userId, [...readers]),
          gt(subscriptions.id, after),
          eq(subscriptions.name, notice.name),
          lte(subscriptions.activatedAt, new Date(pointer.created_at)),
          prefilter(notice),
        ),
      )
      .orderBy(subscriptions.id)
      .limit(100)
    if (!recipients.length) return
    const batch = await Promise.all(
      recipients.map(async ({ id: subscriptionId, generation }) => {
        const id = createHash('sha256').update(JSON.stringify([sourceId, subscriptionId, generation, notice.eventId])).digest('hex')
        return queued({ id, sourceId, subscriptionId, generation, notice }, id)
      }),
    )
    await submit(batch, publish)
    if (recipients.length < 100) return
    after = recipients.at(-1)!.id
  }
}
