import 'server-only'
import type { Board, InboxItemView, MessageView } from '@vercel/board'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import type { InboxChange, InboxView } from './model'

export function inboxItem<T>(item: InboxItemView, render: (message: InboxItemView['first']) => T) {
  return {
    id: item.message ?? item.thread,
    thread: item.thread,
    first: render(item.first),
    last: render(item.last),
    reasons: item.reasons,
    unread: item.unread,
    unreadFrom: item.unreadFrom,
    unreadTask: item.unreadTask,
    snoozed: item.snoozed,
    at: item.at,
  }
}

export async function inboxPage(board: Board, userId: string, view: InboxView, limit: number, before?: string) {
  const page = await board.inbox.items({ limit, before, unread: view === 'unread', snoozed: view === 'snoozed' })
  // On managed Board, page.unread counts even channels excluded by the profile's 'can'.
  // Report only items the person can still read. A short page may still have an older cursor.
  const access = await channelAccess(pool, userId)
  const items = page.items.filter(({ first }) => CHANNEL_PATTERN.test(first.channel) && access.canRead(first.channel))
  return { items, cursor: page.cursor, older: page.older }
}

// Callers authorize the target using their session or OAuth grant. The SDK acts only as the
// current profile. A saved reply is its own item, so don't substitute the thread's root here.
export async function changeInbox(board: Board, input: InboxChange) {
  const { action } = input
  if (action === 'follow' || action === 'unfollow') {
    await board.inbox[action]('channel' in input ? { channel: input.channel } : { thread: input.id })
    return
  }
  if (!('id' in input)) throw new Error('Missing inbox item')
  switch (action) {
    case 'add':
      await board.inbox.add(input.id)
      break
    case 'remove':
      await board.inbox.remove(input.id)
      break
    case 'read':
    case 'unread':
      await board.inbox.mark(input.id, { unread: action === 'unread' })
      break
    case 'snooze':
      await board.inbox.snooze(input.id, input.until!)
      break
    case 'unsnooze':
      await board.inbox.snooze(input.id, null)
      break
  }
}

// Board lists explicit thread subscriptions newest first, including the ones
// created by a post or mention. A follow cannot predate the root.
export async function followsThread(board: Board, root: Pick<MessageView, 'id' | 'createdAt'>, signal?: AbortSignal) {
  let before: string | undefined
  do {
    signal?.throwIfAborted()
    const { follows, older } = await board.inbox.follows({ limit: 100, before })
    if (follows.some((row) => row.thread === root.id)) return true
    if (!older || older === before || follows.some((row) => row.thread && row.at < root.createdAt)) return false
    before = older
  } while (before)
  return false
}

export function validSnooze(until?: string) {
  return Boolean(until && Number.isFinite(Date.parse(until)) && Date.parse(until) > Date.now())
}
