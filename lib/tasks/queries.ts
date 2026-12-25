import 'server-only'
import type { MessageView } from '@vercel/board'

import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { NEEDS_CHANNEL, orNull } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { INTERNAL_SCOPE } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { knownAuthors } from '@/lib/people'
import type { Page } from '@/lib/types'

import { fieldFilter } from './labels'
import { isTaskRoot, taskCapabilities } from './policy'
import type { TaskPerson } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

const TASK_LIMIT = 500
const TASK_PAGE = 100
const DEPENDENCY_PREVIEW = 240

export const dependencyRoots = async (messages: (MessageView | null | undefined)[], access: ChannelAccess) => {
  const roots = messages.filter(isTaskRoot)
  const visible = new Map<string, MessageView>(roots.filter(({ deleted }) => !deleted).map((root) => [root.id, root]))
  const missing = new Set(roots.flatMap(({ task }) => task.needs).filter((id) => !visible.has(id)))
  await Promise.all(
    Array.from(missing, async (id) => {
      try {
        const dependency = await readableRoot(id, access)
        if (isTaskRoot(dependency)) {
          visible.set(id, dependency)
        }
      } catch (error) {
        console.error('[t-board] cannot check task dependency:', error)
      }
    })
  )
  return visible
}

export const dependencyOutcomes = (root: MessageView, visible: ReadonlyMap<string, MessageView>, names: Map<string, string>) =>
  (root.task?.needs ?? [])
    .flatMap((id) => visible.get(id) ?? [])
    .flatMap((dependency) => taskSnapshot(dependency) ?? [])
    .map(({ id, root: { text }, state, assignee, result, reason, blocked }) => ({
      id,
      text: mentionsAsHandles(text, names).slice(0, DEPENDENCY_PREVIEW),
      state,
      assignee,
      result,
      reason: reason ?? blocked?.reason ?? null,
    }))

export type TaskContext = Awaited<ReturnType<typeof taskContext>>

export const taskContext = async (member: TaskPerson, access: ChannelAccess, messages: MessageView[]) => {
  const [authors, principal, visible] = await Promise.all([knownAuthors(member), boardPrincipal(team), dependencyRoots(messages, access)])
  return { ...authors, principal, visible, viewer: { ...INTERNAL_SCOPE, profile: member.handle, person: member } }
}

export type ChatTask = NonNullable<ReturnType<typeof projectTask>>

export interface TasksPage extends Page<ChatTask> {
  channelRequired?: boolean
}

export const projectTask = (message: MessageView, context: TaskContext, replies: number) => {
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

export const taskPage = async (
  member: TaskPerson,
  access: ChannelAccess,
  { channel, after, project, limit = TASK_PAGE }: { channel?: string; after?: string; project?: string; limit?: number }
) => {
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
  { channel, project }: { channel?: string; project?: string }
): Promise<TasksPage> => {
  const tasks = collectPages(
    async (after, collected) =>
      await taskPage(member, access, { channel, project, after, limit: Math.min(TASK_PAGE, TASK_LIMIT - collected) }),
    { maxItems: TASK_LIMIT }
  )
  return (await orNull(tasks, NEEDS_CHANNEL)) ?? { items: [], next: null, channelRequired: true }
}
