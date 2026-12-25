import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { APP_URL } from '@/lib/app-url'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { threadPath } from '@/lib/channels/routes'
import { expectedResult } from '@/lib/spaces/expected-result'
import { holdsClaim, taskCapabilities } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from '../context'
import { messageView, viewContext } from '../views'
import type { ViewContext } from '../views'
import { readTaskRoot } from './access'
import { claimInfo } from './claims'

export const PREVIEW_LENGTH = 180

const availableActions = (caller: Caller, message: MessageView, context: Pick<ViewContext, 'identities' | 'principal'>): string[] => {
  const task = taskSnapshot(message)
  if (!task) {
    return []
  }
  const can = taskCapabilities(task.root, caller, context.identities, context.principal)
  return caller.tools.filter(({ capabilities }) => capabilities?.some((capability) => can[capability]) === true).map(({ name }) => name)
}

export const compactTask = (caller: Caller, row: ThreadSummaryView, context: Pick<ViewContext, 'names' | 'identities' | 'principal'>) => {
  const task = row.message.deleted ? null : taskSnapshot(row.message)
  if (!task) {
    return null
  }
  const { root, needs, claimedBy, claimUntil, blocked, reason, result, ...summary } = task
  return {
    ...summary,
    url: APP_URL + threadPath(task.channel, task.id),
    ...(claimedBy !== null && { claimedBy }),
    title: mentionsAsHandles(root.text, context.names).slice(0, PREVIEW_LENGTH),
    replies: row.replies,
    ...(blocked && { blocked: blocked.reason.slice(0, PREVIEW_LENGTH) }),
    ...(reason !== null && reason !== '' && { reason: reason.slice(0, PREVIEW_LENGTH) }),
    ...(result !== null && result !== '' && { result: result.slice(0, PREVIEW_LENGTH) }),
    ...(claimUntil !== null && holdsClaim(caller, root) && { claim: claimInfo(claimUntil, task.epoch) }),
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

export const changeTask = async (caller: Caller, id: string, change: (root: TaskRoot) => Promise<unknown>) => {
  await change(await readTaskRoot(caller, id))
  return { task: await freshTask(caller, id) }
}
