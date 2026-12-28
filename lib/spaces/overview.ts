import 'server-only'
import type { InboxItemView, ThreadSummaryView } from '@vercel/board'
import { cache } from 'react'

import { mapInBatches } from '@/lib/batches'
import { handleOf } from '@/lib/board/actors'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import type { Channel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { collectInbox } from '@/lib/inbox/board'
import type { SessionMember } from '@/lib/session'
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
const UNREAD_LIMIT = 200

export interface SpaceUnread {
  count: number
  more: boolean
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
  space: SpaceOption
  channel: string
  author: ChatAuthor
  text: string
  at: string
  href: string
}

export interface Overview {
  waiting: TaskRow[]
  unread: { rows: MessageRow[]; more: boolean }
  assigned: TaskRow[]
  created: TaskRow[]
  follow: TaskRow[]
  partial: SpaceOption[]
}

const unreadInbox = cache(async ({ userId, handle }: SessionMember): Promise<{ items: UnreadItem[]; more: boolean }> => {
  const access = await channelAccess(db, userId, {})
  const { items, more } = await collectInbox(handle, access, 'unread', UNREAD_LIMIT)
  return { items: items.map((item) => ({ channel: access.at(item.first.channel), item })), more }
})

export const unreadBySpace = async (member: SessionMember): Promise<ReadonlyMap<string, SpaceUnread>> => {
  const { items, more } = await unreadInbox(member)
  const unread = new Map<string, SpaceUnread>()
  for (const { channel } of items) {
    unread.set(channel.space, { count: (unread.get(channel.space)?.count ?? 0) + 1, more })
  }
  return unread
}

const listedTasks = async ({ access, member }: SpaceSession): Promise<ThreadSummaryView[] | null> => {
  try {
    const board = scopedBoard(access, member.handle)
    const [open, ...recent] = await Promise.all([
      collectPages(async (after) => {
        const { tasks, next } = await taskQueuePage(board, { state: 'open', after, limit: TASK_PAGE })
        return { items: tasks, cursor: next }
      }),
      ...(['failed', 'completed'] as const).map(async (state) => await board.tasks.list({ state, latest: true, limit: RECENT_TASKS })),
    ])
    return [...open.items, ...recent.flatMap(({ tasks }) => tasks)]
  } catch (error) {
    if (needsChannel(error)) {
      return null
    }
    throw error
  }
}

const readSpace = async (member: SessionMember, space: Space, unread: UnreadItem[]) => {
  const session = await sessionIn(member, space)
  const listed = await listedTasks(session)
  const summaries = listed ?? []
  const context = await taskContext(
    session,
    summaries.map(({ message }) => message)
  )
  const tasks = summaries.flatMap(({ message, replies }): TaskRow[] => {
    const task = projectTask(message, context, replies)
    return task ? [{ space, task, title: taskTitle(message), version: message.version, href: openPath(space.path, task.id) }] : []
  })
  const messages = unread.map(({ channel, item: { last, message, thread, unreadFrom, at } }): MessageRow => ({
    space,
    channel: channel.name,
    author: context.author(handleOf(last)),
    text: last.deleted ? '' : mentionsAsHandles(last.text),
    at,
    href: threadIn(
      inboxPath(space.path, 'all'),
      message ?? thread,
      message === null && unreadFrom !== null ? { unread: unreadFrom } : undefined
    ),
  }))
  return { tasks, messages, partial: listed ? [] : [space] }
}

type TaskGroup = 'waiting' | 'assigned' | 'created' | 'follow'

const groupFor =
  (me: string) =>
  ({ space, task }: TaskRow): TaskGroup | null => {
    const { state, stop, assignee, creator } = task
    const mine = (actor: ChatAuthor | null) => actor?.handle === me || actor?.via === me
    if (stop?.waitsFor === me) {
      return 'waiting'
    }
    if (!isFinished(state) && mine(assignee)) {
      return 'assigned'
    }
    if (mine(creator) && (needsReview(state) || (state === 'completed' && assignee?.handle !== me))) {
      return 'created'
    }
    return space.side === 'team' && (needsReview(state) || (isOpen(state) && !assignee)) ? 'follow' : null
  }

export const overview = async (member: SessionMember): Promise<Overview> => {
  const [spaces, { items, more }] = await Promise.all([openSpaces(db, member.userId), unreadInbox(member)])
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
  const created = inGroup('created')
  const delivered = created.filter(({ task }) => task.state === 'completed').toSorted((a, b) => b.version - a.version)
  return {
    waiting: inGroup('waiting'),
    unread: { rows: read.flatMap(({ messages }) => messages).toSorted((a, b) => b.at.localeCompare(a.at)), more },
    assigned: inGroup('assigned'),
    created: [...created.filter(({ task }) => task.state !== 'completed'), ...delivered.slice(0, DELIVERIES)],
    follow: inGroup('follow'),
    partial: read.flatMap(({ partial }) => partial),
  }
}
