import 'server-only'
import { createHash } from 'node:crypto'
import { Queue } from '@vercel/queue'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { and, eq, gt, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { archivedChannel, channelMember, mcpEventSubscription as subscriptions, oauthConsent, privateChannel } from '@/lib/db/schema'
import type { EventPointer } from './policy'
import { MESSAGE_POSTED, TASK_CHANGED, workspaceId } from './source'
import { encryptionKey, liveSubscriptions } from './store'

export const TOPIC = 'bacheca-board-event'
export const eventQueue = new Queue({ routing: 'follow', ...(!process.env.VERCEL_REGION && { region: 'iad1' }) })

interface Notice {
  eventId: string
  name: typeof MESSAGE_POSTED | typeof TASK_CHANGED
  timestamp: string
  data: EventPointer
  cursor: null
}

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

async function queued(job: Delivery, idempotencyKey: string) {
  // Authenticate jobs and keep channel names out of Queue diagnostics.
  const payload = await symmetricEncrypt({ key: encryptionKey(TOPIC), data: JSON.stringify(job) })
  return { payload, idempotencyKey }
}

async function submit(batch: Batch, publish: Publish) {
  const results = await publish(TOPIC, batch)
  if (results.length !== batch.length || results.some((result) => result.status === 'failed'))
    throw new Error('Incomplete event delivery batch')
}

export async function decodeJob(payload: string): Promise<Delivery> {
  const data = await symmetricDecrypt({ key: encryptionKey(TOPIC), data: payload })
  return JSON.parse(data)
}

// Board supplies the canonical root in message.re. Filter before queueing
// and recheck all permissions at delivery. An unmatched event costs no send.
export async function distribute(pointer: EventPointer, publish: Publish = enqueue) {
  const sourceId = workspaceId()
  const notice: Notice = {
    name: 'is_root' in pointer ? MESSAGE_POSTED : TASK_CHANGED,
    eventId: pointer.change_id,
    timestamp: new Date(pointer.created_at).toISOString(),
    data: pointer,
    cursor: null,
  }
  const filters = subscriptions.arguments
  let after = ''
  for (;;) {
    const recipients = await db
      .select({ id: subscriptions.id, generation: subscriptions.generation })
      .from(subscriptions)
      // A wildcard must not fan out private activity to every app on the Board.
      .innerJoin(oauthConsent, eq(subscriptions.consentId, oauthConsent.id))
      .leftJoin(archivedChannel, eq(archivedChannel.path, pointer.channel_name))
      .leftJoin(privateChannel, eq(privateChannel.path, pointer.channel_name))
      .leftJoin(channelMember, and(eq(channelMember.path, privateChannel.path), eq(channelMember.userId, oauthConsent.userId)))
      .where(
        and(
          liveSubscriptions(sourceId),
          isNull(archivedChannel.path),
          or(isNull(privateChannel.path), isNotNull(channelMember.userId)),
          gt(subscriptions.id, after),
          eq(subscriptions.name, notice.name),
          lte(subscriptions.activatedAt, new Date(pointer.created_at)),
          sql`(${filters}->>'channel' is null or ${filters}->>'channel' = ${pointer.channel_name})`,
          sql`(${filters}->>'thread_id' is null or ${filters}->>'thread_id' = ${pointer.thread_id})`,
          'is_root' in pointer && !pointer.is_root ? sql`${filters}->>'roots_only' is distinct from 'true'` : undefined,
          'state' in pointer ? sql`(${filters}->>'state' is null or ${filters}->>'state' = ${pointer.state})` : undefined,
        ),
      )
      .orderBy(subscriptions.id)
      .limit(100)
    if (!recipients.length) return
    const batch = await Promise.all(
      recipients.map(async (recipient) => {
        if (!recipient.generation) throw new Error('Unverified subscription')
        const id = createHash('sha256')
          .update(JSON.stringify([sourceId, recipient.id, recipient.generation, notice.eventId]))
          .digest('hex')
        return queued({ id, sourceId, subscriptionId: recipient.id, generation: recipient.generation, notice }, id)
      }),
    )
    await submit(batch, publish)
    if (recipients.length < 100) return
    after = recipients.at(-1)!.id
  }
}
