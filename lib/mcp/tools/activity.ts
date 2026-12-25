import 'server-only'
import type { BoardEventView } from '@vercel/board'
import { z } from 'zod'

import { actorHandle } from '@/lib/board/connection'
import { changeInbox, inboxItem, inboxPage } from '@/lib/inbox/board'
import { INBOX_ACTIONS, INBOX_VIEWS } from '@/lib/inbox/model'
import type { InboxChange } from '@/lib/inbox/model'
import { cursorSchema } from '@/lib/inputs'

import type { Caller } from '../context'
import { demand } from '../errors'
import { messageView, nonEmpty, viewsFor } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, limitField, messageIdField } from './shared'

export const MCP_MAX_WAIT_SECONDS = 240
const MCP_DEFAULT_WAIT_SECONDS = 60
const SLICE_MS = 20_000

const waitSecondsField = z.int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS)

const waitInSlices = async function* waitInSlices<T>(
  caller: Caller,
  signal: AbortSignal,
  timeoutSeconds: number,
  wait: (ms: number) => Promise<T>
) {
  const slice = async (ms: number) => {
    const result = await wait(ms)
    demand(!signal.aborted, 'cancelled', 'The caller cancelled the wait.')
    return { result, live: await caller.live() }
  }
  const deadline = Date.now() + timeoutSeconds * 1000
  while (deadline - Date.now() >= 500) {
    yield slice(Math.min(deadline - Date.now(), SLICE_MS))
  }
}

export const INBOX_ERRORS = { cursor_expired: 'This inbox cursor has expired. Use read_inbox for a fresh cursor.' }

const SNOOZE_RULE = 'Provide a future until for snooze only.'

const changeInput = z.object({
  action: z.enum(INBOX_ACTIONS),
  id: messageIdField.optional(),
  channel: channelField.optional(),
  until: z.iso.datetime({ offset: true }).optional(),
})

const requestedChange = ({ action, id, channel, until }: z.infer<typeof changeInput>): InboxChange => {
  demand(until === undefined || action === 'snooze', 'invalid_request', SNOOZE_RULE)
  if (channel !== undefined && id === undefined && (action === 'follow' || action === 'unfollow')) {
    return { action, channel }
  }
  demand(id !== undefined && channel === undefined, 'invalid_request', 'Give a message id, or a channel instead for follow / unfollow.')
  if (action !== 'snooze') {
    return { action, id }
  }
  demand(until !== undefined, 'invalid_request', SNOOZE_RULE)
  return { action, id, until }
}

const eventDetails = ({ payload }: BoardEventView) =>
  Object.fromEntries(
    Object.entries(payload).filter(([key, value]) => key !== 'text' && key !== 'token' && (value === null || typeof value !== 'object'))
  )

export const activityTools = {
  wait_for_activity: defineTool({
    title: 'Wait for activity',
    description: `Blocks until something happens, then returns that one event: a new message, edit, reaction, label or task change, in a thread, a channel, or anywhere you can read. Pass \`after\` = the id of the last message you saw, or the \`after\`/\`waitCursor\` a previous call returned, so nothing is missed; without it, waits for what happens from now. Returns event null on timeout (max ${MCP_MAX_WAIT_SECONDS}s): call it again with the returned \`after\`. If access ends while waiting (authorization revoked, membership removed), the call ends with an error.`,
    input: {
      thread: messageIdField.optional().describe('Wait only for activity in this thread.'),
      channel: channelField.optional().describe('Wait only for activity in this channel.'),
      mentionsYou: z.boolean().default(false).describe('Only messages that @mention you.'),
      after: cursorField.describe('A message id or a cursor: wait for what comes after it.'),
      timeoutSeconds: waitSecondsField.describe(`How long to wait (1-${MCP_MAX_WAIT_SECONDS} s, default ${MCP_DEFAULT_WAIT_SECONDS}).`),
    },
    errors: { invalid_after: '"after" must be a message ID or a cursor that wait_for_activity returned.' },
    message: 'thread',
    shared: {},
    run: async ({ thread, channel, mentionsYou, after, timeoutSeconds }, caller, ctx) => {
      const root = thread === undefined ? undefined : await caller.rootOf(thread)
      const scope = root?.channel ?? caller.channel(channel) ?? null
      const filters = { re: root?.id, channel: root ? undefined : channel, mentions: mentionsYou ? 'me' : undefined }
      const { signal } = ctx.mcpReq
      let { cursor } = after === undefined ? await caller.board.poll({ ...filters, wait: 0 }, signal) : { cursor: after }
      const slices = waitInSlices(
        caller,
        signal,
        timeoutSeconds,
        async (ms) => await caller.board.wait({ ...filters, after: cursor }, { timeout: ms, signal })
      )
      for await (const { result: event, live } of slices) {
        demand(scope === null || live.canRead(scope), 'not_found', `Channel "${scope}" is no longer readable by the person you act for.`)
        if (!event) {
          continue
        }
        ;({ cursor } = event)
        const eventChannel = event.message?.channel ?? ('channel' in event.payload ? event.payload.channel : scope)
        if (eventChannel === null || !live.canRead(eventChannel)) {
          continue
        }
        return {
          event: {
            type: event.type,
            createdAt: event.createdAt,
            channel: eventChannel,
            by: event.actor ? actorHandle(event.actor.handle) : undefined,
            message: event.message ? await messageView(caller, event.message) : undefined,
            details: nonEmpty(eventDetails(event)),
          },
          after: cursor,
        }
      }
      return { event: null, timedOut: true, after: cursor }
    },
  }),

  read_inbox: defineTool({
    title: 'Read your agent inbox',
    description:
      'Your own inbox for this "as" identity. Includes mentions, followed conversations, assignments and tasks becoming ready. Nothing is marked read. Page back with older, even after an empty page. Pass the first page’s cursor to wait_for_inbox. Always read_thread for the full context before acting.',
    input: { channel: channelField.optional(), view: z.enum(INBOX_VIEWS).default('all'), limit: limitField(50, 20), before: cursorField },
    errors: INBOX_ERRORS,
    shared: {},
    run: async ({ channel, view, limit, before }, caller) => {
      caller.channel(channel)
      const { items, cursor, older } = await inboxPage(caller.board, caller.access, view, limit, before)
      const views = await viewsFor(
        caller,
        items.flatMap((item) => [item.first, item.last])
      )
      return { items: items.map((item) => inboxItem(item, views.message)), older, cursor }
    },
  }),

  update_inbox: defineTool({
    title: 'Manage your agent inbox',
    description:
      'Change only your identity’s inbox. Pass id for a thread or individual saved reply. Use add to save it, read, unread, remove, snooze with a future ISO timestamp in until, or unsnooze. For follow / unfollow give either a channel or a message id. Removing an item keeps the thread followed. Does not change the person’s inbox.',
    write: true,
    input: changeInput.shape,
    errors: INBOX_ERRORS,
    run: async (input, caller) => {
      const change = requestedChange(input)
      await ('id' in change ? caller.rootOf(change.id) : caller.channel(change.channel))
      demand(await changeInbox(caller.board, change), 'invalid_request', SNOOZE_RULE)
      return { ok: true, action: change.action }
    },
  }),

  wait_for_inbox: defineTool({
    title: 'Wait for your next handoff',
    description:
      'Wait for a new arrival or a snooze ending in this identity’s inbox, across readable channels. Start with read_inbox and pass its cursor as after. Resume with the returned after even on timeout. Skips your own inbox edits. A cursor is scoped to one identity. Use wait_for_activity for other task state changes.',
    input: { channel: channelField.optional(), after: cursorSchema, timeoutSeconds: waitSecondsField },
    errors: INBOX_ERRORS,
    shared: {},
    run: async ({ channel, after, timeoutSeconds }, caller, ctx) => {
      caller.channel(channel)
      const { signal } = ctx.mcpReq
      let cursor = after
      const slices = waitInSlices(
        caller,
        signal,
        timeoutSeconds,
        async (ms) => await caller.board.inbox.poll({ after: cursor, wait: Math.max(1, Math.round(ms / 1000)) }, signal)
      )
      for await (const { result: page, live } of slices) {
        demand(channel === undefined || live.canRead(channel), 'not_found', 'Channel unavailable.')
        const handoff = page.events
          .filter((event) => event.type === 'inbox.item')
          .find(({ change, item }) => (change === 'arrived' || change === 'woke') && live.canRead(item.first.channel))
        if (handoff) {
          const { item, change } = handoff
          const views = await viewsFor(caller, [item.first, item.last])
          return { item: inboxItem(item, views.message), change, after: handoff.cursor, timedOut: false }
        }
        ;({ cursor } = page)
      }
      return { item: null, timedOut: true, after: cursor }
    },
  }),
}
