import 'server-only'
import type { Experimental_McpEventDelivery } from '@vercel/connect/mcp'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { team } from '@/lib/board'
import { asBoardError } from '@/lib/board/errors'
import { db } from '@/lib/db'
import { mcpEventSource as sources } from '@/lib/db/schema'
import { messagePointer } from './policy'
import { acceptPost, distribute, terminateSource, type BoardNotice, type Publish } from './queue'
import { activeSourceId, eventConfig, MESSAGE_POSTED, resolvedSource, sourceIsActive } from './source'

const boardPost = messagePointer
  .extend({
    team_id: z.string(),
    board_id: z.string(),
    board_name: z.string().optional(),
  })
  .strip()

// Only the Connect verifier can supply this envelope. Context and callback URL
// parameters are intentionally never used to bind a workspace or a principal.
export async function receiveEvent(delivery: Experimental_McpEventDelivery, publish?: Publish) {
  const config = eventConfig()
  if (!config) return 404
  const source = await resolvedSource(config)
  // Connect can deliver before its subscribe call has finished committing locally.
  if (!source || source.status === 'starting' || source.status === 'pending') return 503
  if (source.subscriptionId !== delivery.subscriptionId || source.connectorId !== delivery.source.connectorId) return 403
  const id = delivery.subscriptionId
  if ('control' in delivery && delivery.control.type === 'terminated') {
    await db
      .update(sources)
      .set({ status: 'stopped', updatedAt: new Date() })
      .where(and(eq(sources.key, config.key), eq(sources.subscriptionId, id)))
    await terminateSource(id, publish)
    return 204
  }
  if (!(await sourceIsActive(source))) return 204
  if ('control' in delivery) {
    await distribute(id, delivery.deliveryId, { type: 'gap', cursor: `gap_${delivery.deliveryId}`, truncated: true }, publish)
    return 204
  }

  const { event } = delivery
  if (event.name !== MESSAGE_POSTED) return 204
  const parsed = boardPost.safeParse(event.data)
  if (!parsed.success) return 204
  const data = parsed.data
  if (data.team_id !== config.teamId || data.change_id !== event.eventId) return 403
  if (
    config.board.startsWith('brd_')
      ? data.board_id !== config.board
      : data.board_name && data.board_name.toLowerCase() !== config.board.toLowerCase()
  )
    return 403

  const pointer = messagePointer.parse({
    change_id: data.change_id,
    message_id: data.message_id,
    thread_id: data.thread_id,
    channel_name: data.channel_name,
    is_root: data.is_root,
    created_at: data.created_at,
  })
  await acceptPost(id, delivery.deliveryId, pointer, publish)
  return 204
}

export async function routePost({ sourceId, deliveryId, pointer: data }: BoardNotice, publish?: Publish) {
  if (sourceId !== (await activeSourceId())) return
  // Resolve the Board pointer under the configured Board, including when a provider
  // omits board_name. Never copy text, attachments, actor IDs or provider context.
  const thread = await team.thread(data.message_id, { limit: 1 }).catch((error) => {
    if (asBoardError(error)?.status === 404) return null
    throw error
  })
  if (
    !thread ||
    thread.message.deleted ||
    thread.message.channel !== data.channel_name ||
    data.is_root !== (thread.message.id === data.message_id)
  )
    return
  const pointer = { ...data, thread_id: thread.message.id }
  await distribute(
    sourceId,
    deliveryId,
    {
      eventId: data.change_id,
      name: MESSAGE_POSTED,
      timestamp: new Date(data.created_at).toISOString(),
      data: pointer,
      cursor: null,
    },
    publish,
  )
}
