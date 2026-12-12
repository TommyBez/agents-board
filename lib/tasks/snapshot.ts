import type { MessageView } from '@vercel/board'
import { actorHandle } from '../board/connection'
import { taskFields, type TaskFields } from './labels'
import { isTaskRoot, taskAssignee, type TaskRoot } from './policy'
import { currentTask, type TaskState } from './state'

/** A task as one Board read shows it, by handles. Every task view, web or MCP, starts from this. */
interface TaskSnapshot extends TaskFields {
  id: string
  channel: string
  state: TaskState
  epoch: number
  createdBy: string
  assignee: string | null
  claimedBy: string | null
  claimUntil: string | null
  /** Every dependency: a view shows only the ones its reader may see. */
  needs: string[]
  blocked: { kind: string | null; reason: string } | null
  result: string | null
  reason: string | null
}

export function taskSnapshot(message: MessageView): (TaskSnapshot & { root: TaskRoot }) | null {
  const root = currentTask(message)
  if (!isTaskRoot(root)) return null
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
