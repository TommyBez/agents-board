import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { namedAuthors } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { scopedBoard } from '@/lib/board/scope'
import type { Channel, ChannelAccess } from '@/lib/channels/visibility'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { participants } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'
import type { ChatAuthor, ChatTask, Page } from '@/lib/types'

import { dependencyRoots } from './dependencies'
import { fieldFilter } from './labels'
import { taskCapabilities } from './policy'
import type { TaskViewer } from './policy'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'

const TASK_LIMIT = 500
const TASK_PAGE = 100

export interface TasksPage extends Page<ChatTask> {
  channelRequired?: boolean
}

interface TaskContext {
  access: ChannelAccess
  viewer: TaskViewer
  identities: Identities
  author: (handle: string) => ChatAuthor
  principal: string
  visible: ReadonlyMap<string, MessageView>
}

export const taskContext = async (
  { member, space, access, agents }: SpaceSession,
  messages: (MessageView | null | undefined)[]
): Promise<TaskContext> => {
  const [identities, actors, principal, visible] = await Promise.all([
    listExternalAgentIdentities(space.id),
    participants(space, { agents }),
    boardPrincipal(team),
    dependencyRoots(messages, access),
  ])
  const viewer = { organizationId: space.id, profile: member.handle, person: member }
  return { access, viewer, identities, author: namedAuthors(actors, identities), principal, visible }
}

export const projectTask = (message: MessageView, context: TaskContext, replies: number): ChatTask | null => {
  const snapshot = message.deleted ? null : taskSnapshot(message)
  if (!snapshot) {
    return null
  }
  const { root, needs, createdBy, assignee, claimedBy, ...task } = snapshot
  const { access, viewer, identities, author } = context
  return {
    ...task,
    channel: access.at(root.channel).name,
    text: mentionsAsHandles(root.text),
    createdAt: root.createdAt,
    creator: author(createdBy),
    assignee: assignee === null ? null : author(assignee),
    workingBy: claimedBy === null ? null : author(claimedBy),
    needs: needs.filter((id) => context.visible.has(id)),
    replies,
    can: taskCapabilities(root, viewer, identities, context.principal),
  }
}

interface TaskQuery {
  channel?: Channel
  after?: string
  project?: string
  limit?: number
}

export const taskPage = async (session: SpaceSession, { channel, after, project, limit = TASK_PAGE }: TaskQuery): Promise<TasksPage> => {
  const { member, access } = session
  const page = await dashboardPage(scopedBoard(access, member.handle, false, channel?.path), {
    channel: channel?.path,
    after,
    limit,
    label: fieldFilter({ project }).label,
  })
  const live = await access.recheck()
  const rows: ThreadSummaryView[] = page.tasks.filter(({ message }) => live.canRead(message.channel))
  const context = await taskContext(
    { ...session, access: live },
    rows.map(({ message }) => message)
  )
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return { items, next: page.next }
}

export const taskList = async (session: SpaceSession, { channel, project }: Pick<TaskQuery, 'channel' | 'project'>): Promise<TasksPage> => {
  try {
    return await collectPages(
      async (after, collected) => {
        const limit = Math.min(TASK_PAGE, TASK_LIMIT - collected)
        const { items, next } = await taskPage(session, { channel, project, after, limit })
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
