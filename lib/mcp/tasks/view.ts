import 'server-only'
import { APP_URL } from '@/lib/app-url'
import { channelPath } from '@/lib/channels/policy'
import { actorHandle } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { taskFields } from '@/lib/tasks/fields'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { canAssign, currentTask, isFinished, isTaskRoot, mayManageTask, taskAssignee } from '@/lib/tasks/policy'
import type { Caller } from '../context'
import { messageView, viewContext, type ViewContext } from '../views'
import { readTaskRoot, taskOwner } from './access'
import { claimInfo, heldByYou, mayClaim } from './claims'

export function availableActions(caller: Caller, root: MessageView): string[] {
  root = currentTask(root)
  if (!caller.canWrite || !isTaskRoot(root) || !mayManageTask(caller.member, root)) return []
  const { state } = root.task
  const owns = taskOwner(caller, root) !== 'other'
  const actions: string[] = []
  if (state === 'ready' && mayClaim(caller, root)) actions.push('claim_task')
  if (state === 'claimed' && heldByYou(caller, root)) actions.push('renew_task', 'complete_task', 'fail_task', 'block_task', 'release_task')
  if (state === 'failed') actions.push('reopen_task')
  if (state === 'blocked' && owns) actions.push('unblock_task', 'set_task_needs')
  if ((state === 'ready' || state === 'waiting') && owns) actions.push('block_task', 'set_task_needs')
  if (canAssign(state)) actions.push('assign_task')
  if (!isFinished(state)) actions.push('label_message')
  if (!isFinished(state) && owns) actions.push('cancel_task')
  return actions
}

// A resume call should fit in a small context window. Read authoritative queues even
// when a notification has already been read, dismissed or snoozed.
export function compactTask(caller: Caller, row: ThreadSummaryView, names: Map<string, string>) {
  const root = currentTask(row.message)
  if (root.deleted || !isTaskRoot(root)) return null
  return {
    id: root.id, channel: root.channel, url: `${APP_URL}${channelPath(root.channel)}?thread=${encodeURIComponent(root.id)}`,
    createdBy: actorHandle(root.task.by),
    ...(root.task.claim && { claimedBy: actorHandle(root.task.claim.actor) }),
    title: mentionsAsHandles(root.text, names).slice(0, 180),
    ...taskFields(root.labels), state: root.task.state, epoch: root.task.epoch, assignee: taskAssignee(root), replies: row.replies,
    ...(root.task.blocked && { blocked: root.task.blocked.reason.slice(0, 180) }),
    ...(root.task.reason && { reason: root.task.reason.slice(0, 180) }),
    ...(root.task.result && { result: root.task.result.slice(0, 180) }),
    ...(root.task.claim && heldByYou(caller, root) && { claim: claimInfo(root.task.claim.until, root.task.epoch) }),
    availableActions: availableActions(caller, root),
  }
}

export function taskResult(caller: Caller, root: MessageView, context: ViewContext, replies?: number) {
  return { ...messageView(root, context), ...(replies !== undefined ? { replies } : {}), availableActions: availableActions(caller, root) }
}

export async function freshTask(caller: Caller, id: string) {
  const root = await readTaskRoot(caller, id)
  return taskResult(caller, root, await viewContext(caller, [root]))
}
