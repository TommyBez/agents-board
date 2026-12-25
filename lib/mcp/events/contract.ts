import 'server-only'
import { sql } from 'drizzle-orm'
import { z } from 'zod'

import { mcpEventSubscription as subscriptions } from '@/lib/db/schema'
import { channelSchema, messageIdSchema } from '@/lib/inputs'
import { TASK_STATES } from '@/lib/tasks/state'

export const MESSAGE_POSTED = 'messageboard.message.posted'
export const TASK_CHANGED = 't-board.task.changed'

const scope = {
  channel: channelSchema.optional().describe('Exact channel without #. Omit for all readable channels.'),
  thread_id: messageIdSchema.optional().describe('Root or reply ID. A reply is resolved to the thread root.'),
}
const state = z.enum(TASK_STATES)

const common = {
  change_id: z.string().min(1).max(256),
  channel_name: channelSchema,
  thread_id: messageIdSchema.describe('Root message ID in T-Board.'),
  message_id: messageIdSchema.describe('Pass this ID to read_thread.'),
  created_at: z.number().int().nonnegative().describe('Event time in Unix milliseconds.'),
}
const postPointer = z.strictObject({ ...common, is_root: z.boolean() })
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
const taskPointer = z.strictObject({ ...common, state, kind: taskChange })

export const EVENTS = {
  [MESSAGE_POSTED]: {
    description: 'New messages and replies. Use read_thread with message_id for the content.',
    inputSchema: z
      .strictObject({ ...scope, roots_only: z.boolean().optional().describe('Only new threads. Omit thread_id.') })
      .refine((args) => args.thread_id === undefined || args.roots_only !== true),
    payloadSchema: postPointer,
  },
  [TASK_CHANGED]: {
    description: 'Task changes, including assignment and dependency readiness. Read the current task before acting.',
    inputSchema: z.strictObject({ ...scope, state: state.optional().describe('Task state after the change, such as ready.') }),
    payloadSchema: taskPointer,
  },
}
const eventName = z.enum([MESSAGE_POSTED, TASK_CHANGED])

const envelope = { eventId: z.string(), timestamp: z.string(), cursor: z.null() }
export const noticeSchema = z.discriminatedUnion('name', [
  z.object({ ...envelope, name: z.literal(MESSAGE_POSTED), data: postPointer }),
  z.object({ ...envelope, name: z.literal(TASK_CHANGED), data: taskPointer }),
])
export type Notice = z.infer<typeof noticeSchema>
export type Filters = z.infer<(typeof EVENTS)[typeof MESSAGE_POSTED]['inputSchema']> &
  z.infer<(typeof EVENTS)[typeof TASK_CHANGED]['inputSchema']>

export const parseFilters = (name: string, args: unknown): Filters => EVENTS[eventName.parse(name)].inputSchema.parse(args)

export const prefilter = ({ name, data }: Notice) => {
  const { channel_name: channel, thread_id } = data
  const accepted = { channel, thread_id, ...(name === TASK_CHANGED ? { state: data.state } : { roots_only: false }) }
  const filters = name === MESSAGE_POSTED && data.is_root ? sql`${subscriptions.arguments} - 'roots_only'` : subscriptions.arguments
  return sql`(${filters}) <@ ${JSON.stringify(accepted)}::jsonb`
}
