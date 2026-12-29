import 'server-only'
import { sql } from 'drizzle-orm'
import { z } from 'zod'

import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { channelSchema, messageIdSchema } from '@/lib/inputs'
import { TASK_STATES } from '@/lib/tasks/state'

export const MESSAGE_POSTED = 'messageboard.message.posted'
export const TASK_CHANGED = 't-board.task.changed'
type EventName = typeof MESSAGE_POSTED | typeof TASK_CHANGED

const scope = {
  space: z.string().trim().min(1).optional().describe('Space slug from whoami. Required when connected to more than one space.'),
  channel: channelSchema.optional().describe('Exact channel without #. Omit for all readable channels.'),
  thread_id: messageIdSchema.optional().describe('Root or reply ID. A reply is resolved to the thread root.'),
}
const state = z.enum(TASK_STATES)
const postFilters = z
  .strictObject({ ...scope, roots_only: z.boolean().optional().describe('Only new threads. Omit thread_id.') })
  .refine((args) => args.thread_id === undefined || args.roots_only !== true)
const taskFilters = z.strictObject({ ...scope, state: state.optional().describe('Task state after the change, such as ready.') })

const common = {
  change_id: z.string().min(1).max(256),
  space: z.string().min(1),
  channel_name: channelSchema,
  thread_id: messageIdSchema.describe('Root message ID in T-Board.'),
  message_id: messageIdSchema.describe('Pass this ID to read_thread.'),
  created_at: z.number().int().nonnegative().describe('Event time in Unix milliseconds.'),
}
export const postPointer = z.strictObject({ ...common, is_root: z.boolean() })
export const taskChange = z.enum([
  'task.created',
  'task.assigned',
  'task.needs_changed',
  'task.ready',
  'task.claimed',
  'task.released',
  'task.expired',
  'task.completed',
  'task.failed',
  'task.blocked',
  'task.unblocked',
  'task.canceled',
  'task.reopened',
])
export const taskPointer = z.strictObject({ ...common, state, kind: taskChange })

export type PointerNotice =
  | { name: typeof MESSAGE_POSTED; data: z.infer<typeof postPointer> }
  | { name: typeof TASK_CHANGED; data: z.infer<typeof taskPointer> }
export type Filters = z.infer<typeof postFilters> & z.infer<typeof taskFilters>

export const isEventName = (name: string): name is EventName => name === MESSAGE_POSTED || name === TASK_CHANGED

export const eventSchemas = (name: EventName) =>
  name === MESSAGE_POSTED ? { input: postFilters, payload: postPointer } : { input: taskFilters, payload: taskPointer }

export const parseFilters = (name: string, args: unknown): Filters => {
  if (!isEventName(name)) {
    throw new Error('Unsupported event')
  }
  return eventSchemas(name).input.parse(args)
}

export const matches = (filters: Filters, notice: PointerNotice): boolean => {
  const { data } = notice
  if (filters.space !== undefined && filters.space !== data.space) {
    return false
  }
  if (filters.channel !== undefined && filters.channel !== data.channel_name) {
    return false
  }
  if (filters.thread_id !== undefined && filters.thread_id !== data.thread_id) {
    return false
  }
  if (filters.roots_only === true && !(notice.name === MESSAGE_POSTED && notice.data.is_root)) {
    return false
  }
  if (filters.state && !(notice.name === TASK_CHANGED && notice.data.state === filters.state)) {
    return false
  }
  return true
}

export const prefilter = (notice: PointerNotice) => {
  const filters = subscriptions.arguments
  const { data } = notice
  return sql.join(
    [
      sql`(${filters}->>'space' is null or ${filters}->>'space' = ${data.space})`,
      sql`(${filters}->>'channel' is null or ${filters}->>'channel' = ${data.channel_name})`,
      sql`(${filters}->>'thread_id' is null or ${filters}->>'thread_id' = ${data.thread_id})`,
      notice.name === MESSAGE_POSTED && notice.data.is_root ? sql`true` : sql`${filters}->>'roots_only' is distinct from 'true'`,
      notice.name === TASK_CHANGED
        ? sql`(${filters}->>'state' is null or ${filters}->>'state' = ${notice.data.state})`
        : sql`${filters}->>'state' is null`,
    ],
    sql` and `
  )
}
