import 'server-only'
import type { MessageView } from '@vercel/board'
import { canAssign, isFinished, isTaskRoot, mayManageTask } from '@/lib/tasks/policy'
import type { Caller } from '../context'
import { messageView, viewContext, type ViewContext } from '../views'
import { readTaskRoot, taskOwner } from './access'
import { heldByYou, mayClaim } from './claims'

function availableActions(caller: Caller, root: MessageView): string[] {
  if (!caller.canWrite || !isTaskRoot(root) || !mayManageTask(caller.member, root)) return []
  const { state } = root.task
  const owns = taskOwner(caller, root) !== 'other'
  const actions: string[] = []
  if (state === 'ready' && mayClaim(caller, root)) actions.push('claim_task')
  if (state === 'claimed' && heldByYou(caller, root)) actions.push('renew_task', 'complete_task', 'fail_task', 'block_task', 'release_task')
  if (state === 'failed') actions.push('reopen_task')
  if (state === 'blocked' && owns) actions.push('unblock_task')
  if ((state === 'ready' || state === 'waiting') && owns) actions.push('block_task', 'set_task_needs')
  if (canAssign(state)) actions.push('assign_task')
  if (!isFinished(state) && owns) actions.push('cancel_task')
  return actions
}

export function taskResult(caller: Caller, root: MessageView, context: ViewContext, replies?: number) {
  return { ...messageView(root, context), ...(replies !== undefined ? { replies } : {}), availableActions: availableActions(caller, root) }
}

export async function freshTask(caller: Caller, id: string) {
  const root = await readTaskRoot(caller, id)
  return taskResult(caller, root, await viewContext(caller, [root]))
}
