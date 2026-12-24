import 'server-only'
import type { Board } from '@vercel/board'
import { z } from 'zod'

import { changeInbox, inboxItem, inboxPage } from '@/lib/inbox/board'
import { INBOX_ACTIONS, INBOX_VIEWS } from '@/lib/inbox/model'
import type { InboxChange } from '@/lib/inbox/model'
import { cursorSchema } from '@/lib/inputs'

import { ToolError } from '../errors'
import { messageView, viewContext } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, limitField, messageIdField } from './shared'
import { waitInSlices, waitSecondsField } from './wait'

export const INBOX_ERRORS = { cursor_expired: 'This inbox cursor has expired. Use read_inbox for a fresh cursor.' }

const invalidSnooze = () => new ToolError('invalid_request', 'Provide a future until for snooze only.')

interface ChangeRequest {
  action: InboxChange['action']
  id?: string
  channel?: string
  until?: string
}

const requestedChange = ({ action, id, channel, until }: ChangeRequest): InboxChange => {
  if (until !== undefined && action !== 'snooze') {
    throw invalidSnooze()
  }
  if (channel !== undefined && id === undefined && (action === 'follow' || action === 'unfollow')) {
    return { action, channel }
  }
  if (id === undefined || channel !== undefined) {
    throw new ToolError('invalid_request', 'Give a message id, or a channel instead for follow / unfollow.')
  }
  if (action !== 'snooze') {
    return { action, id }
  }
  if (until === undefined) {
    throw invalidSnooze()
  }
  return { action, id, until }
}

type InboxEvent = Awaited<ReturnType<Board['inbox']['poll']>>['events'][number]

const isHandoff = (event: InboxEvent): event is Extract<InboxEvent, { type: 'inbox.item' }> =>
  event.type === 'inbox.item' && (event.change === 'arrived' || event.change === 'woke')

export const inboxTools = [
  defineTool(
    'read_inbox',
    {
      title: 'Read your agent inbox',
      description:
        'Your own inbox for this "as" identity. Includes mentions, followed conversations, assignments and tasks becoming ready. Nothing is marked read. Page back with older, even after an empty page. Pass the first page’s cursor to wait_for_inbox. Always read_thread for the full context before acting.',
      input: { channel: channelField.optional(), view: z.enum(INBOX_VIEWS).default('all'), limit: limitField(50, 20), before: cursorField },
      errors: INBOX_ERRORS,
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ channel, view, limit, before }, caller) => {
      if (channel !== undefined) {
        caller.channel(channel)
      }
      const { items, cursor, older } = await inboxPage(caller.board, caller.access, view, limit, before)
      const context = await viewContext(
        caller,
        items.flatMap((item) => [item.first, item.last])
      )
      return { items: items.map((item) => inboxItem(item, (message) => messageView(message, context))), older, cursor }
    }
  ),

  defineTool(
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
      errors: INBOX_ERRORS,
      target: { channel: 'channel', message: 'id' },
    },
    async ({ action, channel, id, until }, caller) => {
      const change = requestedChange({ action, channel: channel === undefined ? undefined : caller.channel(channel), id, until })
      if ('id' in change) {
        await caller.rootOf(change.id)
      }
      const outcome = await changeInbox(caller.board, change)
      if (!outcome.ok) {
        throw invalidSnooze()
      }
      return { ok: true, action }
    }
  ),

  defineTool(
    'wait_for_inbox',
    {
      title: 'Wait for your next handoff',
      description:
        'Wait for a new arrival or a snooze ending in this identity’s inbox, across readable channels. Start with read_inbox and pass its cursor as after. Resume with the returned after even on timeout. Skips your own inbox edits. A cursor is scoped to one identity. Use wait_for_activity for other task state changes.',
      input: { channel: channelField.optional(), after: cursorSchema, timeoutSeconds: waitSecondsField },
      errors: INBOX_ERRORS,
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ channel, after, timeoutSeconds }, caller, ctx) => {
      const watched = channel === undefined ? undefined : caller.channel(channel)
      const { signal } = ctx.mcpReq
      let cursor = after
      const slices = waitInSlices(
        caller,
        signal,
        timeoutSeconds,
        async (ms) => await caller.board.inbox.poll({ after: cursor, wait: Math.max(1, Math.round(ms / 1000)) }, signal)
      )
      for await (const { result: page, live } of slices) {
        if (watched !== undefined && !live.canRead(watched)) {
          throw new ToolError('not_found', 'Channel unavailable.')
        }
        const handoff = page.events.filter(isHandoff).find(({ item }) => live.canRead(item.first.channel))
        if (handoff) {
          const { item, change } = handoff
          const context = await viewContext(caller, [item.first, item.last])
          return {
            item: inboxItem(item, (message) => messageView(message, context)),
            change,
            after: handoff.cursor,
            timedOut: false,
          }
        }
        ;({ cursor } = page)
      }
      return { item: null, timedOut: true, after: cursor }
    }
  ),
]
