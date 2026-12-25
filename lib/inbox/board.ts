import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, InboxItemView, MessageView } from '@vercel/board'

import { collectPages, pages } from '@/lib/board/pages'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards, scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { isFuture } from '@/lib/dates'
import { messageRenderer } from '@/lib/messages/queries'
import type { TaskPerson } from '@/lib/tasks/policy'

import { INBOX_LIMIT } from './model'
import type { InboxChange, InboxView } from './model'

const INBOX_PAGE = 40

export const inboxItem = <T>(
  { message, thread, first, last, reasons, unread, unreadFrom, unreadTask, snoozed, at }: InboxItemView,
  render: (message: MessageView) => T
) => ({ id: message ?? thread, thread, first: render(first), last: render(last), reasons, unread, unreadFrom, unreadTask, snoozed, at })

const inboxItems = async (board: Board, view: InboxView, limit: number, before?: string) =>
  await board.inbox.items({ limit, before, unread: view === 'unread', snoozed: view === 'snoozed' })

export const inboxPage = async (board: Board, access: ChannelAccess, view: InboxView, limit: number, before?: string) => {
  const page = await inboxItems(board, view, limit, before)
  const live = await access.recheck()
  const items = page.items.filter(({ first }) => live.canRead(first.channel))
  return { items, cursor: page.cursor, older: page.older }
}

export const workspaceInbox = async (handle: string, access: ChannelAccess, view: InboxView, limit: number, before?: string) => {
  const boards = readBoards(access, handle)
  const positions = readPositions(boards.length, before)
  const load = async (i: number, size: number) => await inboxItems(boards[i], view, size, (positions[i] ?? '') || undefined)
  const batches = await Promise.all(
    positions.map(async (position, i) => (position === null ? { items: [], older: null } : await load(i, limit)))
  )
  const top = batches
    .flatMap(({ items }, i) => items.map((item) => ({ item, i })))
    .toSorted((a, b) => b.item.at.localeCompare(a.item.at))
    .slice(0, limit)
  const used = boards.map((_, board) => top.filter(({ i }) => i === board).length)
  const next = await Promise.all(
    batches.map(async (batch, i) => {
      if (used[i] === batch.items.length) {
        return batch.older
      }
      if (!used[i]) {
        return positions[i]
      }
      const prefix = await load(i, used[i])
      const last = batch.items[used[i] - 1]
      const reached = prefix.items.at(-1)
      if (reached?.thread !== last.thread || reached.message !== last.message) {
        throw new BoardError('invalid_cursor', 'Inbox changed while reading a page', 400)
      }
      return prefix.older
    })
  )
  const live = await access.recheck()
  return { items: top.map(({ item }) => item).filter(({ first }) => live.canRead(first.channel)), next: nextPosition(next) }
}

export type InboxRow = Awaited<ReturnType<typeof inboxRows>>['items'][number]

export const inboxRows = async (member: TaskPerson, access: ChannelAccess, view: InboxView) => {
  const [{ items, next }, render] = await Promise.all([
    collectPages(
      async (before, collected) => await workspaceInbox(member.handle, access, view, Math.min(INBOX_PAGE, INBOX_LIMIT - collected), before),
      { maxItems: INBOX_LIMIT }
    ),
    messageRenderer(member),
  ])
  return { items: items.map((item) => inboxItem(item, render)), more: next !== null }
}

export const unreadSummary = async (member: Pick<TaskPerson, 'handle'>, access: ChannelAccess) => {
  const { items, next } = await workspaceInbox(member.handle, access, 'unread', INBOX_PAGE)
  return {
    count: items.length,
    more: next !== null,
    channels: [...new Set(items.map(({ first }) => first.channel))],
    ids: items.map((item) => item.message ?? item.thread),
  }
}

export const followedChannels = async (handle: string, access: ChannelAccess): Promise<string[]> => {
  const followed = await Promise.all(readBoards(access, handle).map(async (board) => await board.inbox.follows()))
  const live = await access.recheck()
  return followed.flatMap(({ follows }) => follows.flatMap(({ channel }) => channel ?? [])).filter(live.canRead)
}

export const threadFollowed = async (member: Pick<TaskPerson, 'handle'>, access: ChannelAccess, id: string) => {
  const root = await rootContaining(id, access)
  if (!root) {
    return null
  }
  const { inbox } = scopedBoard(access, member.handle, false, root.channel)
  const all = pages(async (before) => {
    const { follows, older } = await inbox.follows({ limit: 100, before })
    const done = older === before || follows.some((row) => row.thread !== undefined && row.at < root.createdAt)
    return { items: follows, next: done ? null : older }
  })
  for await (const { items: follows } of all) {
    if (follows.some((row) => row.thread === root.id)) {
      return true
    }
  }
  return false
}

export const changeInbox = async ({ inbox }: Board, input: InboxChange) => {
  if (input.action === 'snooze' && !isFuture(input.until)) {
    return { ok: false }
  }
  if ('channel' in input) {
    await inbox[input.action]({ channel: input.channel })
  } else if (input.action === 'follow' || input.action === 'unfollow') {
    await inbox[input.action]({ thread: input.id })
  } else if (input.action === 'add' || input.action === 'remove') {
    await inbox[input.action](input.id)
  } else if (input.action === 'read' || input.action === 'unread') {
    await inbox.mark(input.id, { unread: input.action === 'unread' })
  } else {
    await inbox.snooze(input.id, input.action === 'snooze' ? input.until : null)
  }
  return { ok: true }
}
