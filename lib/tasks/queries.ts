import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { team } from '@/lib/board'
import { authorOf } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { INTERNAL_SCOPE, type ChannelAccess } from '@/lib/channels/visibility'
import type { Identities } from '@/lib/agents'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { ChatTask } from '@/lib/types'
import type { TasksPage } from '@/lib/workspace'
import { dependencyRoots } from './dependencies'
import { fieldFilter } from './labels'
import { taskCapabilities, type TaskPerson, type TaskViewer } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

interface TaskContext {
  viewer: TaskViewer
  identities: Identities
  principal: string
  visible: ReadonlyMap<string, MessageView>
}

export async function taskContext(member: TaskPerson, access: ChannelAccess, messages: (MessageView | null | undefined)[]): Promise<TaskContext> {
  const [identities, principal, visible] = await Promise.all([
    listExternalAgentIdentities(INTERNAL_SCOPE.organizationId),
    boardPrincipal(team),
    dependencyRoots(messages, access),
  ])
  return { viewer: { ...INTERNAL_SCOPE, profile: member.handle, person: member }, identities, principal, visible }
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
    creator: authorOf(createdBy, identities),
    assignee: assignee ? authorOf(assignee, identities) : null,
    workingBy: claimedBy ? authorOf(claimedBy, identities) : null,
    needs: needs.filter((id) => context.visible.has(id)),
    replies,
    can: taskCapabilities(root, viewer, identities, context.principal),
  }
}

interface TaskQuery {
  channel?: string
  after?: string
  project?: string
}

export async function taskPage(member: TaskPerson, access: ChannelAccess, { channel, after, project }: TaskQuery): Promise<TasksPage> {
  const page = await dashboardPage(scopedBoard(access, member.handle, false, channel), {
    channel,
    after,
    limit: 100,
    label: fieldFilter({ project }).label,
  })
  const live = await access.recheck()
  const rows: ThreadSummaryView[] = page.tasks.filter(({ message }) => live.canRead(message.channel))
  const context = await taskContext(member, live, rows.map(({ message }) => message))
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return { items, next: page.next }
}
