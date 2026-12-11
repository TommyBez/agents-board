import 'server-only'
import { team } from '@/lib/board'
import { actorHandle, authorOf } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import type { ChatTask } from '@/lib/types'
import { visibleDependencies } from './dependencies'
import { isTaskRoot, mayManageTask, taskAssignee } from './policy'

export async function listTasks(channel: string, viewer: { userId: string; handle: string; isAdmin: boolean }): Promise<ChatTask[]> {
  const [{ tasks }, identities] = await Promise.all([
    team.tasks.list({ channel, state: 'all', latest: true, limit: 100 }),
    listExternalAgentIdentities(),
  ])
  const visible = await visibleDependencies(tasks.map(({ message }) => message), viewer.userId)
  const items: ChatTask[] = []
  for (const { message, replies } of tasks) {
    if (!isTaskRoot(message)) continue
    const { task } = message
    const assignee = taskAssignee(message)
    const createdBy = actorHandle(task.by)
    items.push({
      id: message.id,
      channel: message.channel,
      text: mentionsAsHandles(message.text),
      state: task.state,
      createdAt: message.createdAt,
      createdBy,
      creator: authorOf(createdBy, identities),
      assignee: assignee ? authorOf(assignee, identities) : null,
      workingBy: task.claim ? authorOf(actorHandle(task.claim.actor), identities) : null,
      result: task.result,
      reason: task.reason,
      needs: task.needs.filter((id) => visible.has(id)),
      replies,
      viewerIsCreator: createdBy === viewer.handle,
      viewerMayManage: mayManageTask(viewer, message),
    })
  }
  return items
}
