import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, InboxItemView, MessageView } from '@vercel/board'

import { mapInBatches } from '@/lib/batches'
import { team } from '@/lib/board'
import { asBoardError } from '@/lib/board/errors'
import { collectPages, pages } from '@/lib/board/pages'
import { nextPosition, readPositions } from '@/lib/board/read-pages'
import { readBoards, scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { homePath } from '@/lib/channels/policy'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { isFuture } from '@/lib/dates'
import { messageRenderer } from '@/lib/messages/queries'
import type { Outcome } from '@/lib/outcome'
import type { SpaceSession } from '@/lib/spaces/session'

import { INBOX_PAGE } from './model'
import type { InboxChange, InboxPage, InboxView, UnreadSummary } from './model'
import { coversChannel } from './thread-notifications'
import type { ThreadNotifications } from './thread-notifications'

const MARK_READ_BATCH = 8
const EMPTY_UNREAD: UnreadSummary = { count: 0, more: false, channels: [], ids: [] }

export const inboxItem = <T>(item: InboxItemView, render: (message: InboxItemView['first']) => T) => ({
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
})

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
  const load = async (i: number, size: number) => {
    const position = positions[i] ?? ''
    return await inboxItems(boards[i], view, size, position === '' ? undefined : position)
  }
  const batches = await Promise.all(
    positions.map(async (position, i) => (position === null ? { items: [], older: null, cursor: null } : await load(i, limit)))
  )
  const top = batches
    .flatMap(({ items }, i) => items.map((item) => ({ item, i })))
    .toSorted((a, b) => b.item.at.localeCompare(a.item.at))
    .slice(0, limit)
  const used = boards.map(() => 0)
  for (const { i } of top) {
    used[i] += 1
  }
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
  return {
    items: top.map(({ item }) => item).filter(({ first }) => live.canRead(first.channel)),
    older: nextPosition(next),
    cursor: nextPosition(batches.map((batch) => batch.cursor)),
  }
}

export const collectInbox = async (
  handle: string,
  access: ChannelAccess,
  view: InboxView,
  limit: number,
  pageSize = limit,
  before?: string
) => {
  let feed: string | null = null
  const { items, next } = await collectPages(
    async (cursor, collected) => {
      const page = await workspaceInbox(handle, access, view, Math.min(pageSize, limit - collected), cursor)
      feed ??= page.cursor
      return { items: page.items, cursor: page.older === cursor ? null : page.older }
    },
    { maxItems: limit, maxPages: Math.max(10, Math.ceil(limit / Math.max(1, pageSize)) * 3), cursor: before }
  )
  return { items, next, feed, more: Boolean(next) }
}

export const inboxRows = async (
  session: SpaceSession,
  view: InboxView,
  { before, limit = INBOX_PAGE }: { before?: string; limit?: number } = {}
): Promise<InboxPage> => {
  const { member, access } = session
  const [{ items, next, feed }, rendererOf] = await Promise.all([
    collectInbox(member.handle, access, view, limit, INBOX_PAGE, before),
    messageRenderer(session),
  ])
  const render = await rendererOf(items.flatMap(({ first, last }) => [first, last]))
  return { items: items.map((item) => ({ ...inboxItem(item, render), version: item.version })), next, feed }
}

export const unreadSummary = async ({ member, access, preview }: SpaceSession): Promise<UnreadSummary> => {
  if (preview || !access.allowed.size) {
    return EMPTY_UNREAD
  }
  const { items, more } = await collectInbox(member.handle, access, 'unread', INBOX_PAGE, INBOX_PAGE)
  return {
    count: items.length,
    more,
    channels: [...new Set(items.map(({ first }) => access.at(first.channel).name))],
    ids: items.map((item) => item.message ?? item.thread),
  }
}

export const markAllRead = async ({ member, access, preview }: SpaceSession): Promise<number> => {
  if (preview || !access.allowed.size) {
    return 0
  }
  const seen = new Set<string>()
  const targets: { id: string; channel: string }[] = []
  for await (const { items } of pages(async (before) => {
    const page = await workspaceInbox(member.handle, access, 'unread', INBOX_PAGE, before)
    return { items: page.items, cursor: page.older === before ? null : page.older }
  })) {
    for (const item of items) {
      const id = item.message ?? item.thread
      if (!seen.has(id)) {
        seen.add(id)
        targets.push({ id, channel: item.first.channel })
      }
    }
  }
  if (!targets.length) {
    return 0
  }
  const live = await access.recheck()
  const readable = targets.filter(({ channel }) => live.canRead(channel))
  const boards = new Map<string, Board>()
  const boardFor = (channel: string) => {
    let board = boards.get(channel)
    if (!board) {
      board = scopedBoard(live, member.handle, false, channel)
      boards.set(channel, board)
    }
    return board
  }
  await mapInBatches(readable, MARK_READ_BATCH, async ({ id, channel }) => {
    try {
      await boardFor(channel).inbox.mark(id, { unread: false })
    } catch (error) {
      if (asBoardError(error)?.code !== 'not_found') {
        throw error
      }
    }
  })
  return readable.length
}

export const followedChannels = async ({ member, access }: SpaceSession): Promise<string[]> => {
  const followed = await Promise.all(readBoards(access, member.handle).map(async (board) => await board.inbox.follows()))
  const live = await access.recheck()
  return followed.flatMap(({ follows }) =>
    follows.flatMap((item) => (item.channel !== undefined && live.canRead(item.channel) ? [live.at(item.channel).name] : []))
  )
}

export const followHome = async (handle: string, space: string): Promise<void> => {
  await team.as(handle).inbox.follow({ channel: homePath(space) })
}

export const threadNotifications = async ({ member, access }: SpaceSession, id: string): Promise<ThreadNotifications | null> => {
  const root = await rootContaining(id, access)
  if (!root) {
    return null
  }
  return await followsThread(scopedBoard(access, member.handle, false, root.channel), root)
}

type ItemAction = Exclude<InboxChange['action'], 'snooze'>

const ITEM_CHANGES: Record<ItemAction, (inbox: Board['inbox'], id: string) => Promise<unknown>> = {
  follow: async (inbox, id) => await inbox.follow({ thread: id }),
  unfollow: async (inbox, id) => await inbox.unfollow({ thread: id }),
  add: async (inbox, id) => await inbox.add(id),
  remove: async (inbox, id) => await inbox.remove(id),
  read: async (inbox, id) => await inbox.mark(id, { unread: false }),
  unread: async (inbox, id) => await inbox.mark(id, { unread: true }),
  unsnooze: async (inbox, id) => await inbox.snooze(id, null),
}

export const changeInbox = async (board: Board, input: InboxChange): Promise<Outcome<'past_date'>> => {
  if (input.action === 'snooze') {
    if (!isFuture(input.until)) {
      return { ok: false, reason: 'past_date' }
    }
    await board.inbox.snooze(input.id, input.until)
  } else if ('channel' in input) {
    await board.inbox[input.action]({ channel: input.channel })
  } else {
    await ITEM_CHANGES[input.action](board.inbox, input.id)
  }
  return { ok: true }
}

const followsThread = async (board: Board, root: Pick<MessageView, 'id' | 'channel'>): Promise<ThreadNotifications> => {
  const all = pages(async (before) => {
    const { follows, older } = await board.inbox.follows({ limit: 100, before })
    const done = older === null || older === before
    return { items: follows, cursor: done ? null : older }
  })
  let channelFollowed = false
  for await (const { items: follows } of all) {
    if (!channelFollowed && follows.some((row) => row.channel !== undefined && coversChannel(row.channel, root.channel))) {
      channelFollowed = true
    }
    if (follows.some((row) => row.thread === root.id)) {
      return { state: 'followed', channelFollowed }
    }
  }
  return { state: channelFollowed ? 'inherited' : 'muted', channelFollowed }
}
