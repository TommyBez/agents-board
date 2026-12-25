import 'server-only'
import type { MessageView } from '@vercel/board'

import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { scopedBoard } from '@/lib/board/scope'
import { INTERNAL_SCOPE } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { knownAuthors } from '@/lib/people'
import type { ChatTask, Page } from '@/lib/types'

import { dependencyRoots } from './dependencies'
import { fieldFilter } from './labels'
import { taskCapabilities } from './policy'
import type { TaskPerson } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

const TASK_LIMIT = 500
const TASK_PAGE = 100

export interface TasksPage extends Page<ChatTask> {
  channelRequired?: boolean
}

export type TaskContext = Awaited<ReturnType<typeof taskContext>>

export const taskContext = async (member: TaskPerson, access: ChannelAccess, messages: MessageView[]) => {
  const [authors, principal, visible] = await Promise.all([knownAuthors(member), boardPrincipal(team), dependencyRoots(messages, access)])
  return { ...authors, principal, visible, viewer: { ...INTERNAL_SCOPE, profile: member.handle, person: member } }
}

export const projectTask = (message: MessageView, context: TaskContext, replies: number): ChatTask | null => {
  const snapshot = message.deleted ? null : taskSnapshot(message)
  if (!snapshot) {
    return null
  }
  const { root, needs, createdBy, assignee, claimedBy, ...task } = snapshot
  const { viewer, identities, authorNamed, principal, visible } = context
  return {
    ...task,
    text: mentionsAsHandles(root.text),
    createdAt: root.createdAt,
    creator: authorNamed(createdBy),
    assignee: assignee === null ? null : authorNamed(assignee),
    workingBy: claimedBy === null ? null : authorNamed(claimedBy),
    needs: needs.filter((id) => visible.has(id)),
    replies,
    can: taskCapabilities(root, viewer, identities, principal),
  }
}

interface TaskQuery {
  channel?: string
  after?: string
  project?: string
  limit?: number
}

export const taskPage = async (
  member: TaskPerson,
  access: ChannelAccess,
  { channel, after, project, limit = TASK_PAGE }: TaskQuery
): Promise<TasksPage> => {
  const page = await dashboardPage(scopedBoard(access, member.handle, false, channel), {
    channel,
    after,
    limit,
    label: fieldFilter({ project }).label,
  })
  const live = await access.recheck()
  const rows = page.tasks.filter(({ message }) => live.canRead(message.channel))
  const roots = rows.map(({ message }) => message)
  const context = await taskContext(member, live, roots)
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return { items, next: page.next }
}

export const taskList = async (
  member: TaskPerson,
  access: ChannelAccess,
  { channel, project }: Pick<TaskQuery, 'channel' | 'project'>
): Promise<TasksPage> => {
  try {
    return await collectPages(
      async (after, collected) => {
        const limit = Math.min(TASK_PAGE, TASK_LIMIT - collected)
        const { items, next } = await taskPage(member, access, { channel, project, after, limit })
        return { items, cursor: next }
      },
      { maxItems: TASK_LIMIT }
    )
  } catch (error) {
    if (needsChannel(error)) {
      return { items: [], next: null, channelRequired: true }
    }
    throw error
  }
}
