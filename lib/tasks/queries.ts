import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { team } from '@/lib/board'
import { namedAuthors } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { INTERNAL_SCOPE, type ChannelAccess } from '@/lib/channels/visibility'
import type { Identities } from '@/lib/agents'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { listActors } from '@/lib/people'
import type { ChatAuthor, ChatTask, Page } from '@/lib/types'
import { dependencyRoots } from './dependencies'
import { fieldFilter } from './labels'
import { taskCapabilities, type TaskPerson, type TaskViewer } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

const TASK_LIMIT = 500
const TASK_PAGE = 100

export interface TasksPage extends Page<ChatTask> {
  channelRequired?: boolean
}

interface TaskContext {
  viewer: TaskViewer
  identities: Identities
  author: (handle: string) => ChatAuthor
  principal: string
  visible: ReadonlyMap<string, MessageView>
}

export async function taskContext(member: TaskPerson, access: ChannelAccess, messages: (MessageView | null | undefined)[]): Promise<TaskContext> {
  const [identities, actors, principal, visible] = await Promise.all([
    listExternalAgentIdentities(INTERNAL_SCOPE.organizationId),
    listActors(member),
    boardPrincipal(team),
    dependencyRoots(messages, access),
  ])
  const viewer = { ...INTERNAL_SCOPE, profile: member.handle, person: member }
  return { viewer, identities, author: namedAuthors(actors, identities), principal, visible }
}

export function projectTask(message: MessageView, context: TaskContext, replies: number): ChatTask | null {
  const snapshot = message.deleted ? null : taskSnapshot(message)
  if (!snapshot) return null
  const { root, needs, createdBy, assignee, claimedBy, ...task } = snapshot
  const { viewer, identities, author } = context
  return {
    ...task,
    text: mentionsAsHandles(root.text),
    createdAt: root.createdAt,
    creator: author(createdBy),
    assignee: assignee ? author(assignee) : null,
    workingBy: claimedBy ? author(claimedBy) : null,
    needs: needs.filter((id) => context.visible.has(id)),
    replies,
    can: taskCapabilities(root, viewer, identities, context.principal),
  }
}

interface TaskQuery {
  channel?: string
  after?: string
  project?: string
  limit?: number
}

export async function taskPage(
  member: TaskPerson,
  access: ChannelAccess,
  { channel, after, project, limit = TASK_PAGE }: TaskQuery,
): Promise<TasksPage> {
  const page = await dashboardPage(scopedBoard(access, member.handle, false, channel), {
    channel,
    after,
    limit,
    label: fieldFilter({ project }).label,
  })
  const live = await access.recheck()
  const rows: ThreadSummaryView[] = page.tasks.filter(({ message }) => live.canRead(message.channel))
  const context = await taskContext(member, live, rows.map(({ message }) => message))
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return { items, next: page.next }
}

export async function taskList(
  member: TaskPerson,
  access: ChannelAccess,
  { channel, project }: Pick<TaskQuery, 'channel' | 'project'>,
): Promise<TasksPage> {
  const items: ChatTask[] = []
  let next: string | null = null
  try {
    do {
      const size = Math.min(TASK_PAGE, TASK_LIMIT - items.length)
      const page = await taskPage(member, access, { channel, project, after: next ?? undefined, limit: size })
      items.push(...page.items)
      next = page.next
    } while (next && items.length < TASK_LIMIT)
  } catch (error) {
    if (needsChannel(error)) return { items: [], next: null, channelRequired: true }
    throw error
  }
  return { items, next }
}
