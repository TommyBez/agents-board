import type { MessageView } from '@vercel/board'

import { actorHandle } from '../board/connection'
import { mentionsAsHandles } from '../board/mention-text'
import { taskFields } from './labels'
import type { TaskFields } from './labels'
import { isTaskRoot, taskAssignee } from './permissions'
import type { TaskRoot } from './permissions'
import { currentTask } from './state'
import type { TaskState } from './state'

const MAX_TITLE = 200

export interface TaskSnapshot extends TaskFields {
  root: TaskRoot
  id: string
  state: TaskState
  epoch: number
  createdBy: string
  assignee: string | null
  claimedBy: string | null
  claimUntil: string | null
  needs: string[]
  blocked: { kind: string | null; reason: string } | null
  result: string | null
  reason: string | null
}

export const taskSnapshot = (message: MessageView): TaskSnapshot | null => {
  const root = currentTask(message)
  if (!isTaskRoot(root)) {
    return null
  }
  const { task } = root
  return {
    root,
    id: root.id,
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

export const taskTitle = (message: MessageView, names?: ReadonlyMap<string, string>): string =>
  mentionsAsHandles(message.text, names).split('\n')[0].slice(0, MAX_TITLE)
