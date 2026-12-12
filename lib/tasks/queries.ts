import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { team } from '@/lib/board'
import { authorOf } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities, type Identities } from '@/lib/external-agents'
import type { ChatTask } from '@/lib/types'
import type { TasksPage } from '@/lib/workspace'
import { dependencyRoots } from './dependencies'
import { fieldFilter } from './labels'
import { taskCapabilities, type TaskPerson, type TaskViewer } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

export interface TaskContext {
  viewer: TaskViewer
  identities: Identities
  principal: string
  /** The dependencies this member may see. */
  visible: ReadonlyMap<string, MessageView>
}

export async function taskContext(member: TaskPerson, access: ChannelAccess, messages: (MessageView | null | undefined)[]): Promise<TaskContext> {
  const [identities, principal, visible] = await Promise.all([
    listExternalAgentIdentities(),
    boardPrincipal(team),
    dependencyRoots(messages, access),
  ])
  return { viewer: { profile: member.handle, person: member }, identities, principal, visible }
}

export function projectTask(message: MessageView, context: TaskContext, replies: number): ChatTask | null {
  const snapshot = message.deleted ? null : taskSnapshot(message)
  if (!snapshot) return null
  const { root, needs, createdBy, assignee, claimedBy, ...task } = snapshot
  const { viewer, identities } = context
  return {
    ...task,
    text: mentionsAsHandles(root.text),
    createdAt: root.createdAt,
    createdBy,
    creator: authorOf(createdBy, identities),
    assignee: assignee ? authorOf(assignee, identities) : null,
    workingBy: claimedBy ? authorOf(claimedBy, identities) : null,
    needs: needs.filter((id) => context.visible.has(id)),
    replies,
    labels: root.labels,
    can: taskCapabilities(root, viewer, identities, context.principal),
  }
}

export async function taskPage(member: TaskPerson, channel?: string, after?: string, project?: string): Promise<TasksPage | null> {
  const access = await channelAccess(pool, member.userId)
  if (channel && !access.canRead(channel)) return null
  const page = await dashboardPage(scopedBoard(access, member.handle), { channel, after, limit: 100, label: fieldFilter({ project }).label })
  const live = await access.recheck()
  const rows: ThreadSummaryView[] = page.tasks.filter(({ message }) => live.canRead(message.channel))
  const context = await taskContext(member, live, rows.map(({ message }) => message))
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return { items, next: page.next }
}
