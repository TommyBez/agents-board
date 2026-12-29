import 'server-only'
import type { InboxItemView, ThreadSummaryView } from '@vercel/board'
import { cache } from 'react'

import { mapInBatches } from '@/lib/batches'
import { handleOf } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { readBoards } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import type { Channel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { collectInbox } from '@/lib/inbox/board'
import { snippet } from '@/lib/messages/snippet'
import type { SessionMember } from '@/lib/session'
import { withoutExpectedResult } from '@/lib/tasks/expected-result'
import { compareTasks } from '@/lib/tasks/overview'
import { projectTask, taskContext } from '@/lib/tasks/queries'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskTitle } from '@/lib/tasks/snapshot'
import { isFinished, isOpen, needsReview } from '@/lib/tasks/state'
import type { ChatAuthor, ChatTask } from '@/lib/types'

import { openSpaces } from './access'
import type { Space, SpaceOption } from './model'
import { inboxPath, openPath, threadIn } from './routes'
import { sessionIn } from './session'
import type { SpaceSession } from './session'

const SPACES_AT_ONCE = 4
const TASK_PAGE = 100
const RECENT_TASKS = 50
const DELIVERIES = 10
const UNREAD_PAGE = 200

export interface SpaceUnread {
  count: number
  more: boolean
}

export interface SpaceAttention {
  count: number
  failed: boolean
}

interface UnreadItem {
  channel: Channel
  item: InboxItemView
}

export interface TaskRow {
  space: SpaceOption
  task: ChatTask
  title: string
  version: number
  href: string
}

export interface MessageRow {
  id: string
  version: number
  thread: string
  space: SpaceOption
  channel: string
  author: ChatAuthor
  text: string
  context: string | null
  reasons: string[]
  unreadTask: 'assigned' | 'ready' | null
  at: string
  href: string
}

export interface Overview {
  waiting: TaskRow[]
  unread: { rows: MessageRow[]; more: boolean }
  assigned: TaskRow[]
  completed: TaskRow[]
  follow: TaskRow[]
}

const unreadInbox = cache(async ({ userId, handle }: SessionMember, depth: number): Promise<{ items: UnreadItem[]; more: boolean }> => {
  const access = await channelAccess(db, userId, {})
  const { items, more } = await collectInbox(handle, access, 'unread', depth * UNREAD_PAGE, UNREAD_PAGE)
  return { items: items.map((item) => ({ channel: access.at(item.first.channel), item })), more }
})

export const unreadBySpace = async (member: SessionMember, depth = 1): Promise<ReadonlyMap<string, SpaceUnread>> => {
  const { items, more } = await unreadInbox(member, depth)
  const unread = new Map<string, SpaceUnread>()
  for (const { channel } of items) {
    unread.set(channel.space, { count: (unread.get(channel.space)?.count ?? 0) + 1, more })
  }
  return unread
}

const listedTasks = async ({ access, member }: SpaceSession): Promise<ThreadSummaryView[]> => {
  const groups = await Promise.all(
    readBoards(access, member.handle).map(async (board) => {
      const [open, ...recent] = await Promise.all([
        collectPages(async (after) => {
          const { tasks, next } = await taskQueuePage(board, { state: 'open', after, limit: TASK_PAGE })
          return { items: tasks, cursor: next }
        }),
        ...(['failed', 'completed'] as const).map(async (state) => await board.tasks.list({ state, latest: true, limit: RECENT_TASKS })),
      ])
      return [...open.items, ...recent.flatMap(({ tasks }) => tasks)]
    })
  )
  const live = await access.recheck()
  return groups.flat().filter(({ message }) => live.canRead(message.channel))
}

const readSpace = async (member: SessionMember, space: Space, unread: UnreadItem[]) => {
  const session = await sessionIn(member, space)
  const summaries = await listedTasks(session)
  const context = await taskContext(
    session,
    summaries.map(({ message }) => message)
  )
  const tasks = summaries.flatMap(({ message, replies }): TaskRow[] => {
    const task = projectTask(message, context, replies)
    return task ? [{ space, task, title: taskTitle(message), version: message.version, href: openPath(space.path, task.id) }] : []
  })
  const messages = unread.map(
    ({ channel, item: { first, last, message, thread, unreadFrom, reasons, unreadTask, version, at } }): MessageRow => {
      const firstText = first.deleted ? '' : withoutExpectedResult(mentionsAsHandles(first.text))
      const lastText = last.deleted ? '' : withoutExpectedResult(mentionsAsHandles(last.text))
      const fromReply = last.id !== first.id && lastText.trim() !== ''
      const contextText = fromReply ? snippet(firstText) : ''
      return {
        id: message ?? thread,
        version,
        thread,
        space,
        channel: channel.name,
        author: context.author(handleOf(fromReply ? last : first)),
        text: fromReply ? lastText : firstText,
        context: contextText || null,
        reasons,
        unreadTask,
        at,
        href: threadIn(
          inboxPath(space.path, 'all'),
          message ?? thread,
          message === null && unreadFrom !== null ? { unread: unreadFrom } : undefined
        ),
      }
    }
  )
  return { tasks, messages }
}

type TaskGroup = 'waiting' | 'assigned' | 'completed' | 'follow'

const groupFor =
  (me: string) =>
  ({ space, task }: TaskRow): TaskGroup | null => {
    const { state, stop, assignee, creator } = task
    const mine = (actor: ChatAuthor | null) => actor?.handle === me || actor?.via === me
    if (stop?.waitsFor === me || (!stop && needsReview(state) && (mine(creator) || mine(assignee)))) {
      return 'waiting'
    }
    if (!isFinished(state) && mine(assignee)) {
      return 'assigned'
    }
    if (mine(creator) && state === 'completed' && assignee?.handle !== me) {
      return 'completed'
    }
    return (needsReview(state) && mine(creator)) || (space.side === 'team' && (needsReview(state) || (isOpen(state) && !assignee)))
      ? 'follow'
      : null
  }

const cachedOverview = cache(async (member: SessionMember, depth: number): Promise<Overview> => {
  const [spaces, { items, more }] = await Promise.all([openSpaces(db, member.userId), unreadInbox(member, depth)])
  const read = await mapInBatches(
    spaces,
    SPACES_AT_ONCE,
    async (space) =>
      await readSpace(
        member,
        space,
        items.filter(({ channel }) => channel.space === space.path)
      )
  )
  const groupOf = groupFor(member.handle)
  const rows = read.flatMap(({ tasks }) => tasks).toSorted((a, b) => compareTasks(a.task, b.task))
  const inGroup = (group: TaskGroup) => rows.filter((row) => groupOf(row) === group)
  const delivered = inGroup('completed').toSorted((a, b) => b.version - a.version)
  return {
    waiting: inGroup('waiting'),
    unread: { rows: read.flatMap(({ messages }) => messages).toSorted((a, b) => b.at.localeCompare(a.at)), more },
    assigned: inGroup('assigned'),
    completed: delivered.slice(0, DELIVERIES),
    follow: inGroup('follow'),
  }
})

export const overview = async (member: SessionMember, depth = 1): Promise<Overview> => await cachedOverview(member, depth)

export const waitingBySpace = async (member: SessionMember, depth = 1): Promise<ReadonlyMap<string, SpaceAttention>> => {
  const { waiting } = await cachedOverview(member, depth)
  const attention = new Map<string, SpaceAttention>()
  for (const { space, task } of waiting) {
    const current = attention.get(space.path)
    attention.set(space.path, {
      count: (current?.count ?? 0) + 1,
      failed: (current?.failed ?? false) || task.state === 'failed',
    })
  }
  return attention
}
