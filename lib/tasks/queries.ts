import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { DEV_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { namedAuthors } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { readBoards, scopedBoard } from '@/lib/board/scope'
import type { Channel, ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { participants } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'
import type { ChatAuthor, ChatTask, Page } from '@/lib/types'

import { taskViewer } from './actor'
import { latestDecisions } from './decisions'
import type { Decision } from './decisions'
import { dependencyRoots } from './dependencies'
import { expectedResult, withoutExpectedResult } from './expected-result'
import { fieldFilter } from './labels'
import { isStopped, NO_PERMISSIONS, speaksFor, stoppedTasks, taskPermissions } from './permissions'
import type { TaskViewer } from './permissions'
import { dashboardPage } from './queue'
import { taskSnapshot } from './snapshot'
import { needsReview } from './state'
import { stopOf } from './stops'

const TASK_PAGE = 100

export type TasksPage = Page<ChatTask>

interface TaskContext {
  preview: boolean
  access: ChannelAccess
  viewer: TaskViewer
  identities: Identities
  author: (handle: string) => ChatAuthor
  principal: string
  visible: ReadonlyMap<string, MessageView>
  decisions: ReadonlyMap<string, Decision>
}

export const taskContext = async (session: SpaceSession, messages: (MessageView | null | undefined)[]): Promise<TaskContext> => {
  const { space, access, agents, preview } = session
  const visible = await dependencyRoots(messages, access)
  const [identities, actors, principal, decisions] = await Promise.all([
    listExternalAgentIdentities(space.id),
    participants(space, { agents }),
    boardPrincipal(team),
    latestDecisions(db, space.id, stoppedTasks([...visible.values()])),
  ])
  return {
    preview,
    access,
    viewer: taskViewer(session),
    identities,
    author: namedAuthors(actors, identities),
    principal,
    visible,
    decisions,
  }
}

const belongsTo = (viewer: TaskViewer, creator: string, identities: Identities): boolean =>
  speaksFor(viewer, identities)(creator) || (creator === DEV_PROFILE && viewer.space.manager)

export const projectTask = (message: MessageView, context: TaskContext, replies: number): ChatTask | null => {
  const snapshot = message.deleted ? null : taskSnapshot(message)
  if (!snapshot) {
    return null
  }
  const { root, needs, createdBy, assignee, claimedBy, blocked, ...task } = snapshot
  const { preview, access, viewer, identities, author, visible } = context
  const decision = context.decisions.get(root.id)
  const stop = stopOf(root, decision)
  const awaited = stop?.waitsFor ?? null
  const responsible = stop?.kind === 'proposal' && decision ? decision.requestedBy : createdBy
  const waits = awaited === null ? needsReview(task.state) && belongsTo(viewer, responsible, identities) : awaited === viewer.profile
  const expected = expectedResult(root)
  return {
    ...task,
    channel: access.at(root.channel).name,
    text: mentionsAsHandles(withoutExpectedResult(root.text)),
    createdAt: root.createdAt,
    creator: author(createdBy),
    assignee: assignee === null ? null : author(assignee),
    workingBy: claimedBy === null ? null : author(claimedBy),
    needs: needs.filter((id) => visible.has(id)),
    replies,
    blocked: blocked && { reason: decision?.question ?? blocked.reason },
    stop,
    expected: expected && { ...expected, text: mentionsAsHandles(expected.text) },
    waitsForYou: !preview && waits,
    can: preview ? { ...NO_PERMISSIONS, stopped: isStopped(root) } : taskPermissions(root, viewer, { identities, decision }),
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
  return { items: await renderTasks(session, page.tasks), next: page.next }
}

const renderTasks = async (session: SpaceSession, tasks: ThreadSummaryView[]) => {
  const { access } = session
  const live = await access.recheck()
  const rows: ThreadSummaryView[] = tasks.filter(({ message }) => live.canRead(message.channel))
  const context = await taskContext(
    { ...session, access: live },
    rows.map(({ message }) => message)
  )
  const items = rows.flatMap(({ message, replies }) => projectTask(message, context, replies) ?? [])
  return items
}

export const taskList = async (session: SpaceSession, { channel, project }: Pick<TaskQuery, 'channel' | 'project'>): Promise<TasksPage> => {
  const { access, member } = session
  const boards = channel ? [scopedBoard(access, member.handle, false, channel.path)] : readBoards(access, member.handle)
  const pages = await Promise.all(
    boards.map(
      async (board) =>
        await collectPages(async (after) => {
          const { tasks, next } = await dashboardPage(board, {
            channel: channel?.path,
            after,
            limit: TASK_PAGE,
            label: fieldFilter({ project }).label,
          })
          return { items: tasks, cursor: next }
        })
    )
  )
  return {
    items: await renderTasks(
      session,
      pages.flatMap((page) => page.items)
    ),
    next: null,
  }
}
