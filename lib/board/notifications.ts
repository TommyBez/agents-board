import 'server-only'
import { createHash } from 'node:crypto'
import type { BoardEventView } from '@vercel/board'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { wakeAuthorizedDev } from '@/lib/dev-agent/dispatch'
import { taskChange, type EventPointer } from '@/lib/mcp/events/policy'
import { distribute, type Publish } from '@/lib/mcp/events/queue'
import { eventsEnabled, workspaceId } from '@/lib/mcp/events/source'

// A watcher receives the full Board message. Only a pointer can cross the queue
// boundary. The native cursor identifies a change, never a client replay position.
export function pointerFor(event: BoardEventView): EventPointer | null {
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
  if (type === 'message.posted') return { ...common, is_root: !message.re }
  if (!message.task) return null
  const kind = taskChange.safeParse(type)
  return kind.success ? { ...common, kind: kind.data, state: message.task.state } : null
}

export async function handleBoardEvent(event: BoardEventView, publish?: Publish) {
  const pointer = pointerFor(event)
  if (!pointer) return
  // Both paths tolerate native watcher retries. Finish both before returning
  // control to Board, including when the other path fails.
  const results = await Promise.allSettled([
    wakeAuthorizedDev(event),
    eventsEnabled() ? distribute(pointer, publish) : undefined,
  ])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}
