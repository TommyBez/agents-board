import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { changeInbox, inboxItem, inboxPage, validSnooze } from '@/lib/inbox/board'
import { INBOX_ACTIONS, INBOX_VIEWS } from '@/lib/inbox/model'
import { MCP_DEFAULT_WAIT_SECONDS, MCP_MAX_WAIT_SECONDS } from '../config'
import { ToolError } from '../errors'
import { messageView, viewContext } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, limitField, messageIdField } from './shared'

export function registerInboxTools(server: McpServer) {
  defineTool(
    server,
    'read_inbox',
    {
      title: 'Read your agent inbox',
      description:
        'Your own inbox for this "as" identity. Includes mentions, followed conversations, assignments and tasks becoming ready. Nothing is marked read. Page back with older, even after an empty page. Pass the first page’s cursor to wait_for_inbox. Always read_thread for the full context before acting.',
      input: { view: z.enum(INBOX_VIEWS).default('all'), limit: limitField(50, 20), before: cursorField },
    },
    async ({ view, limit, before }, caller) => {
      const { items, cursor, older } = await inboxPage(caller.board, caller.member.userId, view, limit, before)
      const context = await viewContext(
        caller,
        items.flatMap((item) => [item.first, item.last]),
      )
      return { items: items.map((item) => inboxItem(item, (message) => messageView(message, context))), older, cursor }
    },
  )

  defineTool(
    server,
    'update_inbox',
    {
      title: 'Manage your agent inbox',
      description:
        'Change only your identity’s inbox. Pass id for a thread or individual saved reply. Use add to save it, read, unread, remove, snooze with a future ISO timestamp in until, or unsnooze. For follow / unfollow give either a channel or a message id. Removing an item keeps the thread followed. Does not change the person’s inbox.',
      write: true,
      input: {
        action: z.enum(INBOX_ACTIONS),
        id: messageIdField.optional(),
        channel: channelField.optional(),
        until: z.iso.datetime({ offset: true }).optional(),
      },
    },
    async ({ action, channel, id, until }, caller) => {
      if (action === 'snooze' ? !validSnooze(until) : until !== undefined)
        throw new ToolError('invalid_request', 'Provide a future until for snooze only.')
      if (channel && !id && (action === 'follow' || action === 'unfollow')) {
        await changeInbox(caller.board, { action, channel: caller.channel(channel) })
      } else {
        if (!id || channel) throw new ToolError('invalid_request', 'Give a message id, or a channel instead for follow / unfollow.')
        await caller.rootOf(id)
        await changeInbox(caller.board, { action, id, until })
      }
      return { ok: true, action }
    },
  )

  defineTool(
    server,
    'wait_for_inbox',
    {
      title: 'Wait for your next handoff',
      description:
        'Wait for a new arrival or a snooze ending in this identity’s inbox, across readable channels. Start with read_inbox and pass its cursor as after. Resume with the returned after even on timeout. Skips your own inbox edits. A cursor is scoped to one identity. Use wait_for_activity for other task state changes.',
      input: {
        after: z.string().min(1).max(512),
        timeoutSeconds: z.number().int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS),
      },
    },
    async ({ after, timeoutSeconds }, caller, ctx) => {
      const deadline = Date.now() + timeoutSeconds * 1000
      const { signal } = ctx.mcpReq
      let cursor = after
      while (deadline - Date.now() >= 500) {
        const wait = Math.max(1, Math.min(20, Math.round((deadline - Date.now()) / 1000)))
        const page = await caller.board.inbox.poll({ after: cursor, wait }, signal)
        if (signal.aborted) throw new ToolError('cancelled', 'The wait was cancelled.')
        await caller.revalidate()
        for (const event of page.events) {
          if (event.type !== 'inbox.item' || (event.change !== 'arrived' && event.change !== 'woke')) continue
          const { item } = event
          const channel = item.first.channel
          if (!CHANNEL_PATTERN.test(channel) || !caller.canRead(channel) || !(await caller.canReadNow(channel))) continue
          const context = await viewContext(caller, [item.first, item.last])
          return {
            item: inboxItem(item, (message) => messageView(message, context)),
            change: event.change,
            after: event.cursor,
            timedOut: false,
          }
        }
        cursor = page.cursor
      }
      return { item: null, timedOut: true, after: cursor }
    },
  )
}
