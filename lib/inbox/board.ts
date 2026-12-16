import 'server-only'
import { BoardError, type Board, type InboxItemView, type MessageView } from '@vercel/board'
import { pages } from '@/lib/board/pages'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards } from '@/lib/board/scope'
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
  const live = await access.recheck()
  const items = page.items.filter(({ first }) => live.canRead(first.channel))
  return { items, cursor: page.cursor, older: page.older }
}

export async function workspaceInbox(handle: string, access: ChannelAccess, view: InboxView, limit: number, before?: string) {
  const boards = readBoards(access, handle)
  if (boards.length === 1) return inboxPage(boards[0], access, view, limit, before)
  const positions = readPositions(boards.length, before)
  const load = (i: number, size: number) =>
    boards[i].inbox.items({ limit: size, before: positions[i] || undefined, unread: view === 'unread', snoozed: view === 'snoozed' })
  const batches = await Promise.all(positions.map((position, i) => (position === null ? { items: [], older: null } : load(i, limit))))
  const top = batches
    .flatMap(({ items }, i) => items.map((item) => ({ item, i })))
    .sort((a, b) => b.item.at.localeCompare(a.item.at))
    .slice(0, limit)
  const used = boards.map(() => 0)
  for (const { i } of top) used[i]++
  const next = await Promise.all(
    batches.map(async (batch, i) => {
      if (used[i] === batch.items.length) return batch.older
      if (!used[i]) return positions[i]
      const prefix = await load(i, used[i])
      const last = batch.items[used[i] - 1]
      const reached = prefix.items.at(-1)
      if (reached?.thread !== last.thread || reached.message !== last.message) {
        throw new BoardError('invalid_cursor', 'Inbox changed while reading a page', 400)
      }
      return prefix.older
    }),
  )
  const live = await access.recheck()
  return { items: top.map(({ item }) => item).filter(({ first }) => live.canRead(first.channel)), older: nextPosition(next) }
}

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
