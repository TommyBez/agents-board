import 'server-only'
import type { Board, InboxItemView, MessageView } from '@vercel/board'
import { pages } from '@/lib/board/pages'
import type { ChannelAccess } from '@/lib/channels/visibility'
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

export async function inboxPage(board: Board, access: ChannelAccess, view: InboxView, limit: number, before?: string) {
  const page = await board.inbox.items({ limit, before, unread: view === 'unread', snoozed: view === 'snoozed' })
  // On managed Board, page.unread counts even channels excluded by the profile's 'can'.
  // Report only items the person can still read. A short page may still have an older cursor.
  const live = await access.recheck()
  const items = page.items.filter(({ first }) => live.canRead(first.channel))
  return { items, cursor: page.cursor, older: page.older }
}

// Callers authorize the target using their session or OAuth grant. The SDK acts only as the
// current profile. A saved reply is its own item, so don't substitute the thread's root here.
export async function changeInbox(board: Board, input: InboxChange) {
  if ('channel' in input) {
    await board.inbox[input.action]({ channel: input.channel })
    return
  }
  const { action } = input
  switch (action) {
    case 'follow':
    case 'unfollow':
      await board.inbox[action]({ thread: input.id })
      break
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
  const all = pages(async (before) => {
    signal?.throwIfAborted()
    const { follows, older } = await board.inbox.follows({ limit: 100, before })
    const done = !older || older === before || follows.some((row) => row.thread && row.at < root.createdAt)
    return { items: follows, cursor: done ? null : older }
  })
  for await (const follows of all) if (follows.some((row) => row.thread === root.id)) return true
  return false
}

export function validSnooze(until?: string) {
  return Boolean(until && Number.isFinite(Date.parse(until)) && Date.parse(until) > Date.now())
}
