import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { APP_URL } from '@/lib/app-url'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { threadPath } from '@/lib/channels/routes'
import { holdsClaim, taskAssignee, taskCapabilities } from '@/lib/tasks/policy'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { spaceTools } from '../space-tools'
import type { Caller } from '../context'
import { messageView, viewContext, type ViewContext } from '../views'
import { callerActor, readTaskRoot } from './access'
import { claimInfo } from './claims'

export const PREVIEW_LENGTH = 180

function availableActions(caller: Caller, message: MessageView, context: Pick<ViewContext, 'identities' | 'principal'>): string[] {
  const task = taskSnapshot(message)
  if (!caller.canWrite || !task) return []
  const can = taskCapabilities(task.root, callerActor(caller), context.identities, context.principal)
  const actions: string[] = []
  if (can.claim) actions.push('claim_task')
  if (task.state === 'claimed' && can.held) actions.push('renew_task', 'complete_task', 'fail_task', 'block_task', 'release_task')
  if (can.reopen) actions.push('reopen_task')
  if (can.unblock) actions.push('unblock_task')
  if (caller.space && task.state === 'blocked' && taskAssignee(task.root) === caller.identity.profile) actions.push('block_task')
  if ((task.state === 'ready' || task.state === 'waiting') && can.block) actions.push('block_task')
  if (can.needs) actions.push('set_task_needs')
  if (can.assign) actions.push('assign_task')
  if (can.edit) actions.push('label_message')
  if (can.cancel) actions.push('cancel_task')
  return caller.space ? actions.filter((name) => spaceTools(caller).includes(name)) : actions
}

export function compactTask(caller: Caller, row: ThreadSummaryView, context: Pick<ViewContext, 'names' | 'identities' | 'principal'>) {
  const task = row.message.deleted ? null : taskSnapshot(row.message)
  if (!task) return null
  const { root } = task
  return {
    id: task.id, channel: task.channel, url: APP_URL + threadPath(task.channel, task.id),
    createdBy: task.createdBy,
    ...(task.claimedBy && { claimedBy: task.claimedBy }),
    title: mentionsAsHandles(root.text, context.names).slice(0, PREVIEW_LENGTH),
    project: task.project, priority: task.priority, due: task.due,
    state: task.state, epoch: task.epoch, assignee: task.assignee, replies: row.replies,
    ...(task.blocked && { blocked: task.blocked.reason.slice(0, PREVIEW_LENGTH) }),
    ...(task.reason && { reason: task.reason.slice(0, PREVIEW_LENGTH) }),
    ...(task.result && { result: task.result.slice(0, PREVIEW_LENGTH) }),
    ...(task.claimUntil && holdsClaim(callerActor(caller), root) && { claim: claimInfo(task.claimUntil, task.epoch) }),
    availableActions: availableActions(caller, root, context),
  }
}

export function taskResult(caller: Caller, root: MessageView, context: ViewContext, replies?: number) {
  return { ...messageView(root, context), ...(replies !== undefined ? { replies } : {}), availableActions: availableActions(caller, root, context) }
}

export async function freshTask(caller: Caller, id: string) {
  const root = await readTaskRoot(caller, id)
  return taskResult(caller, root, await viewContext(caller, [root]))
}
