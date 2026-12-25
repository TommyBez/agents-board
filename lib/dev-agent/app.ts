import 'server-only'
import type { BoardEventView, MessageView, TaskView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'

import { runAfterResponse } from '@/lib/after-response'
import { isDevActorId } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { mentionsDev } from '@/lib/board/mention-text'
import { isInternalChannel } from '@/lib/channels/policy'
import { db } from '@/lib/db'
import { failureMessage } from '@/lib/db/failure'
import type { TaskActor } from '@/lib/tasks/commands'
import type { TaskPerson } from '@/lib/tasks/policy'
import { isFinished } from '@/lib/tasks/state'

import { dispatchUrl } from './nudge'
import type { Nudge } from './nudge'
import {
  authorizeThread,
  createDispatch,
  isThreadAuthorized,
  pendingForEvent,
  pendingTaskDispatches,
  retryTaskDispatch,
  withdrawTaskDispatches,
} from './records'

const NUDGE_TIMEOUT_MS = 30_000
const WAKING_CHANGES: ReadonlySet<BoardEventView['type']> = new Set(['task.ready', 'task.needs_changed', 'task.unblocked'])

export const startsDev = async (author: TaskPerson, { channel, re, text }: Pick<MessageView, 'channel' | 're' | 'text'>) =>
  author.isAdmin &&
  isInternalChannel(channel) &&
  (mentionsDev(text) || (re !== null && (await isThreadAuthorized(db, { adminUserId: author.userId, threadId: re, channel }))))

export const devMessagePosted = async (author: TaskPerson, message: MessageView): Promise<void> => {
  const thread = { adminUserId: author.userId, threadId: message.re ?? message.id, channel: message.channel }
  try {
    if (!(await startsDev(author, message))) {
      return
    }
    if (mentionsDev(message.text)) {
      await authorizeThread(db, thread)
    }
    const record = await createDispatch(db, { ...thread, kind: 'message', messageId: message.id })
    if (record) {
      runAfterResponse(nudgeDevAgent(record))
    }
  } catch (error) {
    console.error('[t-board] dev agent authorization failed:', failureMessage(error))
  }
}

export const devTaskChanged: TaskActor['taskChanged'] = async ({ before, after, handedBy }) => {
  const { task } = after
  if (handedBy !== undefined && task && isDevActorId(task.for)) {
    await authorizeDevTask(handedBy, { ...after, task })
  } else if (isDevActorId(before?.task?.for) && !(task && isDevActorId(task.for) && !isFinished(task.state))) {
    await withdrawTaskDispatches(db, after.id, task && isFinished(task.state) ? `task ${task.state}` : 'task reassigned')
  }
  if (!boardDeployment().watchers) {
    runAfterResponse(nudgePendingTasks(after.channel))
  }
}

export const authorizeDevTask = async (adminUserId: string, { id, channel, task }: MessageView & { task: TaskView }): Promise<void> => {
  const thread = { adminUserId, threadId: id, channel }
  await authorizeThread(db, thread)
  await retryTaskDispatch(db, id, task.epoch)
  const record = await createDispatch(db, { ...thread, kind: 'task', messageId: id, taskEpoch: task.epoch })
  if (record && task.state === 'ready') {
    runAfterResponse(nudgeDevAgent(record))
  } else if (record && task.state === 'waiting') {
    runAfterResponse(checkReadiness(id, task.epoch, record))
  }
}

const checkReadiness = async (taskId: string, epoch: number, dispatch: Nudge) => {
  try {
    const { message } = await team.thread(taskId, { limit: 1 })
    const { task } = message
    if (task?.state === 'ready' && task.epoch === epoch && isDevActorId(task.for)) {
      await nudgeDevAgent(dispatch)
    }
  } catch (error) {
    console.warn('[t-board] could not check pending Dev task:', failureMessage(error))
  }
}

const nudgePendingTasks = async (channel: string): Promise<void> => {
  try {
    const records = await pendingTaskDispatches(db, channel)
    await Promise.all(records.map(nudgeDevAgent))
  } catch (error) {
    console.error('[t-board] dev agent nudge failed:', failureMessage(error))
  }
}

export const wakeAuthorizedDev = async ({ type, message }: BoardEventView): Promise<void> => {
  if (!message || message.deleted) {
    return
  }
  const { channel, id, re, task, text } = message
  let match
  if (type === 'message.posted' && (re !== null || mentionsDev(text))) {
    match = { messageId: id }
  } else if (WAKING_CHANGES.has(type) && task?.state === 'ready' && isDevActorId(task.for)) {
    match = { epoch: task.epoch }
  }
  const pending = match ? await pendingForEvent(db, channel, re ?? id, match) : []
  const results = await Promise.all(pending.map(nudgeDevAgent))
  if (results.includes(false)) {
    throw new Error('Eve did not accept the dispatch')
  }
}

const authHeaders = async (): Promise<Record<string, string>> => {
  if (!boardDeployment().hosted) {
    return {}
  }
  const token = await getVercelOidcToken()
  return { authorization: `Bearer ${token}`, 'x-vercel-trusted-oidc-idp-token': token }
}

const nudgeDevAgent = async ({ id }: Nudge): Promise<boolean> => {
  try {
    const response = await fetch(dispatchUrl(), {
      method: 'POST',
      headers: { ...(await authHeaders()), 'content-type': 'application/json' },
      body: JSON.stringify({ id } satisfies Nudge),
      signal: AbortSignal.timeout(NUDGE_TIMEOUT_MS),
      redirect: 'manual',
      cache: 'no-store',
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      console.warn(`[t-board] dev agent dispatch ${id} answered ${response.status}: ${detail.slice(0, 300)}`)
    }
    return response.ok
  } catch (error) {
    console.warn(`[t-board] dev agent dispatch ${id} failed:`, failureMessage(error))
    return false
  }
}
