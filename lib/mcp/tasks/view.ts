import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { APP_URL } from '@/lib/app-url'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { threadPath } from '@/lib/channels/routes'
import { expectedResult } from '@/lib/spaces/expected-result'
import { holdsClaim, taskCapabilities } from '@/lib/tasks/policy'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from '../context'
import { messageView, viewContext } from '../views'
import type { ViewContext } from '../views'
import { callerActor, readTaskRoot } from './access'
import { claimInfo } from './claims'

export const PREVIEW_LENGTH = 180

const availableActions = (caller: Caller, message: MessageView, context: Pick<ViewContext, 'identities' | 'principal'>): string[] => {
  const task = taskSnapshot(message)
  if (!task) {
    return []
  }
  const can = taskCapabilities(task.root, callerActor(caller), context.identities, context.principal)
  return caller.tools.filter(({ capabilities }) => capabilities?.some((capability) => can[capability]) === true).map(({ name }) => name)
}

export const compactTask = (caller: Caller, row: ThreadSummaryView, context: Pick<ViewContext, 'names' | 'identities' | 'principal'>) => {
  const task = row.message.deleted ? null : taskSnapshot(row.message)
  if (!task) {
    return null
  }
  const { root } = task
  const channel = caller.access.at(root.channel)
  return {
    id: task.id,
    channel: channel.name,
    url: APP_URL + threadPath(channel.space, channel.name, task.id),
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
    ...(task.reason !== null && task.reason !== '' && { reason: task.reason.slice(0, PREVIEW_LENGTH) }),
    ...(task.result !== null && task.result !== '' && { result: task.result.slice(0, PREVIEW_LENGTH) }),
    ...(task.claimUntil !== null && holdsClaim(callerActor(caller), root) && { claim: claimInfo(task.claimUntil, task.epoch) }),
    availableActions: availableActions(caller, root, context),
  }
}

export const taskResult = (caller: Caller, root: MessageView, context: ViewContext, replies?: number) => {
  const expected = caller.space && expectedResult(root)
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
