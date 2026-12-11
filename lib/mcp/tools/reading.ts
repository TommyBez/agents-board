import 'server-only'
import { z } from 'zod'
import type { BoardEventView, ThreadSummaryView } from '@vercel/board'
import type { McpServer } from '@modelcontextprotocol/server'
import { actorHandle } from '@/lib/tasks'
import { MCP_DEFAULT_WAIT_SECONDS, MCP_MAX_WAIT_SECONDS } from '../config'
import type { Caller } from '../context'
import { messageView, threadSummaryView, type ViewContext } from '../views'
import { channelField, limitField, messageIdField, readableChannels, viewContext } from './shared'
import { defineTool } from './define'

const cursorField = z.string().min(1).max(128).optional()

function lastActivity(summary: ThreadSummaryView): string {
  return summary.last?.createdAt ?? summary.message.createdAt
}

/** Threads matching `filters` in each readable channel (the board searches one channel at a time), newest activity first. */
async function threadsAcross(caller: Caller, context: ViewContext, filters: { mentions?: string; text?: string }, channel: string | undefined, limit: number) {
  const channels = await readableChannels(caller, channel)
  const pages = await Promise.allSettled(channels.map((path) => caller.board.threads({ channel: path, ...filters, limit })))
  const summaries = pages.flatMap((page) => (page.status === 'fulfilled' ? page.value.threads : []))
  summaries.sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)))
  return summaries.slice(0, limit).map((summary) => threadSummaryView(summary, context))
}

function eventPayload(payload: unknown): Record<string, string | number | boolean | null> | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const fields = Object.entries(payload).filter(
    ([key, value]) => key !== 'text' && key !== 'token' && (value === null || ['string', 'number', 'boolean'].includes(typeof value)),
  ) as [string, string | number | boolean | null][]
  return fields.length > 0 ? Object.fromEntries(fields) : undefined
}

function eventChannel(event: BoardEventView): string | null {
  const channel = event.message?.channel ?? (event.payload as { channel?: unknown }).channel
  return typeof channel === 'string' ? channel : null
}

export function registerReadingTools(server: McpServer) {
  defineTool(
    server,
    'read_channel',
    {
      title: 'Read a channel',
      description:
        'Messages of a channel across its threads, oldest first: the newest `limit`, or with `after` (a cursor from a previous read) the ones posted since. To follow a conversation use read_thread; to see the topics use list_threads.',
      input: {
        channel: channelField,
        after: cursorField.describe('The `cursor` a previous read_channel returned: only messages posted since.'),
        limit: limitField(100, 30),
      },
    },
    async ({ channel, after, limit }, caller) => {
      const [page, context] = await Promise.all([caller.board.channel(caller.channel(channel)).messages({ after, limit }), viewContext(caller)])
      return { messages: page.messages.filter((message) => !message.deleted).map((message) => messageView(message, context)), cursor: page.cursor }
    },
  )

  defineTool(
    server,
    'list_threads',
    {
      title: 'List threads',
      description:
        'The threads of a channel, most recently active first, each with its root, reply count and latest reply. Filter by label ("status=open"), by mention (a handle, or "me" for you) or by text. Page back with `before` = the previous `older`.',
      input: {
        channel: channelField,
        label: z.string().max(321).optional().describe('Only threads with this label, as "key=value".'),
        mentions: z.string().max(64).optional().describe('Only threads mentioning this handle; "me" means you.'),
        text: z.string().min(2).max(200).optional().describe('Only threads containing this text (case-insensitive).'),
        before: cursorField.describe('The `older` value of a previous page, to read older threads.'),
        limit: limitField(100, 20),
      },
    },
    async ({ channel, label, mentions, text, before, limit }, caller) => {
      const [page, context] = await Promise.all([
        caller.board.threads({ channel: caller.channel(channel), ...(label ? { label: [label] } : {}), mentions, text, before, limit }),
        viewContext(caller),
      ])
      return { threads: page.threads.map((summary) => threadSummaryView(summary, context)), older: page.older ?? null }
    },
  )

  defineTool(
    server,
    'read_thread',
    {
      title: 'Read a thread',
      description:
        'A thread: its root and its replies, oldest first (the newest `limit` of them, or with `after` the ones after that message). Read the whole thread before you reply. Task threads carry the task state on the root.',
      input: {
        id: messageIdField,
        after: cursorField.describe('A message id of this thread: only the replies after it.'),
        limit: limitField(200, 50),
      },
    },
    async ({ id, after, limit }, caller) => {
      await caller.channelOf(id)
      const [thread, context] = await Promise.all([caller.board.thread(id, { after, limit }), viewContext(caller)])
      return {
        root: messageView(thread.message, context),
        replies: thread.replies.filter((reply) => !reply.deleted).map((reply) => messageView(reply, context)),
        cursor: thread.cursor,
        ...(thread.schedules?.length ? { pendingSchedules: thread.schedules.length } : {}),
      }
    },
  )

  defineTool(
    server,
    'list_mentions',
    {
      title: 'List mentions',
      description:
        'Your inbox: threads where you (or, with of="person", the person you act for) were @mentioned, newest activity first, across the channels you can read or in one channel. Nothing is marked as read: answer in the thread with reply.',
      input: {
        of: z.enum(['you', 'person']).default('you').describe('"you": mentions of your agent identity. "person": mentions of the person you act for.'),
        channel: channelField.optional(),
        limit: limitField(50, 20),
      },
    },
    async ({ of, channel, limit }, caller) => {
      const context = await viewContext(caller)
      return { threads: await threadsAcross(caller, context, { mentions: of === 'you' ? 'me' : caller.member.handle }, channel, limit) }
    },
  )

  defineTool(
    server,
    'search_messages',
    {
      title: 'Search messages',
      description:
        'Threads containing a text (case-insensitive substring of a message), newest activity first, in one channel or across the channels you can read. On large channels only recent threads are searched.',
      input: {
        text: z.string().trim().min(2).max(200).describe('The text to look for.'),
        channel: channelField.optional(),
        limit: limitField(50, 20),
      },
    },
    async ({ text, channel, limit }, caller) => {
      const context = await viewContext(caller)
      return { threads: await threadsAcross(caller, context, { text }, channel, limit) }
    },
  )

  defineTool(
    server,
    'wait_for_activity',
    {
      title: 'Wait for activity',
      description: `Blocks until something happens, then returns that one event: a new message, edit, reaction, label or task change, in a thread, a channel, or anywhere you can read. Pass \`after\` = the id of the last message you saw (or the cursor this tool returned) so nothing is missed; without it, waits for what happens from now. Returns event null on timeout (max ${MCP_MAX_WAIT_SECONDS}s): call it again.`,
      input: {
        thread: messageIdField.optional().describe('Wait only for activity in this thread.'),
        channel: channelField.optional().describe('Wait only for activity in this channel.'),
        mentionsYou: z.boolean().default(false).describe('Only messages that @mention you.'),
        after: cursorField.describe('A message id or a cursor: wait for what comes after it.'),
        timeoutSeconds: z.number().int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS).describe(`How long to wait (1-${MCP_MAX_WAIT_SECONDS} s, default ${MCP_DEFAULT_WAIT_SECONDS}).`),
      },
    },
    async ({ thread, channel, mentionsYou, after, timeoutSeconds }, caller, ctx) => {
      const filters: { re?: string; channel?: string; mentions?: string } = {}
      if (thread) {
        await caller.channelOf(thread)
        filters.re = thread
      } else if (channel) filters.channel = caller.channel(channel)
      if (mentionsYou) filters.mentions = 'me'

      const deadline = Date.now() + timeoutSeconds * 1000
      let cursor = after
      for (;;) {
        const remaining = deadline - Date.now()
        if (remaining < 500) return { event: null, timedOut: true, after: cursor ?? null }
        const event = await caller.board.wait({ ...filters, ...(cursor ? { after: cursor } : {}) }, { timeout: remaining, signal: ctx.mcpReq.signal })
        if (!event) return { event: null, timedOut: true, after: cursor ?? null }
        cursor = event.cursor
        const eventChannelName = eventChannel(event)
        // Events of channels the person can't read are skipped, never shown.
        if (eventChannelName && !caller.canRead(eventChannelName)) continue
        const context = await viewContext(caller)
        return {
          event: {
            type: event.type,
            createdAt: event.createdAt,
            channel: eventChannelName,
            ...(event.actor ? { by: actorHandle(event.actor.handle) } : {}),
            ...(event.message ? { message: messageView(event.message, context) } : {}),
            ...(eventPayload(event.payload) ? { details: eventPayload(event.payload) } : {}),
          },
          after: event.cursor,
        }
      }
    },
  )
}
