import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { APP_URL } from '@/lib/app-url'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { openPath } from '@/lib/spaces/routes'
import { expectedResult } from '@/lib/tasks/expected-result'
import { holdsClaim, taskPermissions } from '@/lib/tasks/permissions'
import type { TaskPermissions } from '@/lib/tasks/permissions'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from '../context'
import { messageView, stopView, viewContext } from '../views'
import type { CompactContext, ViewContext } from '../views'
import { callerActor, readTaskRoot } from './access'
import { claimInfo } from './claims'

export const PREVIEW_LENGTH = 180

const ACTIONS: Record<string, readonly (keyof TaskPermissions)[]> = {
  label_message: ['edit'],
  claim_task: ['claim'],
  renew_task: ['held'],
  complete_task: ['held'],
  fail_task: ['held'],
  block_task: ['question'],
  request_decision: ['ask', 'withdraw'],
  release_task: ['held'],
  assign_task: ['assign'],
  set_task_needs: ['needs'],
  cancel_task: ['cancel'],
  unblock_task: ['unblock'],
  reopen_task: ['reopen'],
}

const availableActions = (caller: Caller, message: MessageView, { identities, decisions }: CompactContext): string[] => {
  const task = taskSnapshot(message)
  if (!task || !caller.canWrite) {
    return []
  }
  const can = taskPermissions(task.root, callerActor(caller), { identities, decision: decisions.get(task.id) })
  return Object.entries(ACTIONS).flatMap(([tool, capabilities]) => (capabilities.some((capability) => can[capability]) ? [tool] : []))
}

export const compactTask = (caller: Caller, row: ThreadSummaryView, context: CompactContext) => {
  const task = row.message.deleted ? null : taskSnapshot(row.message)
  if (!task) {
    return null
  }
  const { root } = task
  const channel = caller.access.at(root.channel)
  return {
    id: task.id,
    channel: channel.name,
    url: APP_URL + openPath(channel.space, task.id),
    createdBy: task.createdBy,
    ...(task.claimedBy !== null && { claimedBy: task.claimedBy }),
    title: mentionsAsHandles(root.text, context.names).slice(0, PREVIEW_LENGTH),
    project: task.project,
    priority: task.priority,
    due: task.due,
    state: task.state,
    epoch: task.epoch,
    assignee: task.assignee,
    replies: row.replies,
    ...(task.blocked && { blocked: task.blocked.reason.slice(0, PREVIEW_LENGTH) }),
    ...stopView(root, context.decisions),
    ...(task.reason !== null && task.reason !== '' && { reason: task.reason.slice(0, PREVIEW_LENGTH) }),
    ...(task.result !== null && task.result !== '' && { result: task.result.slice(0, PREVIEW_LENGTH) }),
    ...(task.claimUntil !== null && holdsClaim(callerActor(caller), root) && { claim: claimInfo(task.claimUntil, task.epoch) }),
    availableActions: availableActions(caller, root, context),
  }
}

export const taskResult = (caller: Caller, root: MessageView, context: ViewContext, replies?: number) => {
  const expected = expectedResult(root)
  return {
    ...messageView(root, context),
    ...(replies === undefined ? {} : { replies }),
    ...(expected && { expectedResult: mentionsAsHandles(expected.text, context.names) }),
    availableActions: availableActions(caller, root, context),
  }
}

export const freshTask = async (caller: Caller, id: string) => {
  const root = await readTaskRoot(caller, id)
  return taskResult(caller, root, await viewContext(caller, [root]))
}
