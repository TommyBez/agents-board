import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { team } from '@/lib/board'
import { actorHandle, authorOf, type Identities } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import type { ChatTask } from '@/lib/types'
import { visibleDependencies } from './dependencies'
import { dashboardPage } from './queue'
import { taskFields } from './fields'
import { taskPermissions, type TaskViewer } from './permissions'
import { currentTask, isTaskRoot, taskAssignee } from './policy'

export function projectTask(
  message: MessageView,
  viewer: TaskViewer,
  identities: Identities,
  visible: Set<string>,
  replies: number,
  last?: MessageView | null,
): ChatTask | null {
  message = currentTask(message)
  if (!isTaskRoot(message) || message.deleted) return null
  const { task } = message
  const assignee = taskAssignee(message)
  const createdBy = actorHandle(task.by)
  return {
    id: message.id,
    channel: message.channel,
    text: mentionsAsHandles(message.text),
    state: task.state,
    createdAt: message.createdAt,
    updatedAt: last?.createdAt ?? message.createdAt,
    createdBy,
    creator: authorOf(createdBy, identities),
    assignee: assignee ? authorOf(assignee, identities) : null,
    workingBy: task.claim ? authorOf(actorHandle(task.claim.actor), identities) : null,
    claimUntil: task.claim?.until ?? null,
    epoch: task.epoch,
    blocked: task.blocked,
    result: task.result,
    reason: task.reason,
    needs: task.needs.filter((id) => visible.has(id)),
    replies,
    labels: message.labels,
    ...taskFields(message.labels),
    ...taskPermissions(message, viewer, identities),
  }
}

async function taskViews(tasks: ThreadSummaryView[], viewer: TaskViewer): Promise<ChatTask[]> {
  const [visible, identities] = await Promise.all([
    visibleDependencies(
      tasks.map(({ message }) => message),
      viewer.userId,
    ),
    listExternalAgentIdentities(),
  ])
  return tasks.flatMap(({ message, replies, last }) => projectTask(message, viewer, identities, visible, replies, last) ?? [])
}

export async function listTasks(channel: string, viewer: TaskViewer): Promise<ChatTask[]> {
  const { tasks } = await team.tasks.list({ channel, state: 'all', latest: true, limit: 100 })
  return taskViews(tasks, viewer)
}

export async function taskPage(viewer: TaskViewer, channel?: string, after?: string, project?: string) {
  const { board, canRead } = await scopedBoard(viewer.userId, viewer.handle)
  if (channel && !canRead(channel)) return null
  const page = await dashboardPage(board, { channel, after, limit: 100, label: project ? [`project=${project}`] : undefined })
  const access = await channelAccess(pool, viewer.userId)
  const visible = page.tasks.filter(({ message }) => CHANNEL_PATTERN.test(message.channel) && access.canRead(message.channel))
  const items = await taskViews(visible, viewer)
  return { items, next: page.next }
}
