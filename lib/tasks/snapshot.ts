import type { MessageView } from '@vercel/board'

import { actorHandle } from '../board/connection'
import { taskFields } from './labels'
import { isTaskRoot, taskAssignee } from './policy'
import { currentTask } from './state'

export const taskSnapshot = (message: MessageView) => {
  const root = currentTask(message)
  if (!isTaskRoot(root)) {
    return null
  }
  const { task } = root
  return {
    root,
    id: root.id,
    channel: root.channel,
    state: task.state,
    epoch: task.epoch,
    ...taskFields(root.labels),
    createdBy: actorHandle(task.by),
    assignee: taskAssignee(root),
    claimedBy: task.claim ? actorHandle(task.claim.actor) : null,
    claimUntil: task.claim?.until ?? null,
    needs: task.needs,
    blocked: task.blocked ? { kind: task.blocked.kind, reason: task.blocked.reason } : null,
    result: task.result,
    reason: task.reason,
  }
}
