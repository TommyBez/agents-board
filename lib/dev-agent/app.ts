import 'server-only'
import type { BoardEventView, MessageView, TaskView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'

import { runAfterResponse } from '@/lib/after-response'
import { DEV_PROFILE, isDevActorId } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { asBoardError } from '@/lib/board/errors'
import { db } from '@/lib/db'
import { failureMessage } from '@/lib/db/failure'
import type { TaskChange } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/permissions'
import { isFinished } from '@/lib/tasks/state'

import { mentionsDev } from './identity'
import { dispatchUrl } from './nudge'
import type { Nudge } from './nudge'
import {
  claimForTask,
  handTask,
  hasOpened,
  lastGiver,
  pendingForEvent,
  pendingTaskDispatches,
  recordMessage,
  withdrawTaskDispatches,
} from './records'
import { awaitsAnswer } from './tasks'
import { NUDGE_TIMEOUT_MS } from './timing'

interface DevAuthor {
  userId: string
  agents: ReadonlySet<string>
}

export const startsDev = async ({ userId, agents }: DevAuthor, text: string, root: MessageView | null): Promise<boolean> => {
  if (!agents.has(DEV_PROFILE)) {
    return false
  }
  return mentionsDev(text) || (root !== null && (awaitsAnswer(root) || (await hasOpened(db, { threadId: root.id, userId }))))
}

export const devMessagePosted = async (author: DevAuthor, message: MessageView, root: MessageView | null): Promise<void> => {
  const { id, channel, text } = message
  try {
    if (!(await startsDev(author, text, root))) {
      return
    }
    const record = await recordMessage(db, { userId: author.userId, messageId: id, threadId: root?.id ?? id, channel })
    if (record) {
      runAfterResponse(nudgeDevAgent(record.id))
    }
  } catch (error) {
    console.error('[t-board] dev agent authorization failed:', failureMessage(error))
  }
}

export const devDecisionAnswered = async ({ id, channel, task }: MessageView, replyId: string): Promise<void> => {
  if (!isDevActorId(task?.for)) {
    return
  }
  try {
    const userId = await lastGiver(db, id)
    if (userId === null) {
      return
    }
    const record = await recordMessage(db, { userId, messageId: replyId, threadId: id, channel })
    if (record) {
      runAfterResponse(nudgeDevAgent(record.id))
    }
  } catch (error) {
    console.error('[t-board] dev agent was not told of a decision:', failureMessage(error))
  }
}

export const devTaskChanged = async ({ before, after, handedBy }: TaskChange): Promise<void> => {
  const { task } = after
  if (handedBy !== undefined && task && isDevActorId(task.for)) {
    await startTask(handedBy, { ...after, task })
  } else if (isDevActorId(before?.task?.for) && !(task && isDevActorId(task.for) && !isFinished(task.state))) {
    await withdrawTaskDispatches(db, after.id, task && isFinished(task.state) ? `task ${task.state}` : 'task reassigned')
  }
  wakeWithoutWatcher(after.channel)
}

const unlessAlready = async (code: 'claim_lost' | 'task_finished', change: Promise<unknown>): Promise<void> => {
  try {
    await change
  } catch (error) {
    if (asBoardError(error)?.code !== code) {
      throw error
    }
  }
}

export const takeFromDev = async ({ id }: TaskRoot): Promise<void> => {
  const claim = await claimForTask(db, id)
  await withdrawTaskDispatches(db, id, 'task taken back')
  if (claim) {
    await unlessAlready('claim_lost', team.as(DEV_PROFILE).tasks.held(id, claim).release())
  }
  await unlessAlready('task_finished', team.tasks.assign(id, null))
}

const startTask = async (userId: string, { id, channel, task }: MessageView & { task: TaskView }): Promise<void> => {
  const record = await handTask(db, { userId, taskId: id, channel, taskEpoch: task.epoch })
  if (!record) {
    return
  }
  if (task.state === 'ready') {
    runAfterResponse(nudgeDevAgent(record.id))
  }
  if (task.state === 'waiting') {
    runAfterResponse(checkReadiness(id, task.epoch, record.id))
  }
}

const checkReadiness = async (taskId: string, epoch: number, dispatchId: string) => {
  try {
    const { message } = await team.thread(taskId, { limit: 1 })
    const { task } = message
    if (task?.state === 'ready' && task.epoch === epoch && isDevActorId(task.for)) {
      await nudgeDevAgent(dispatchId)
    }
  } catch (error) {
    console.warn('[t-board] could not check pending Dev task:', failureMessage(error))
  }
}

const nudgePendingTasks = async (channel: string): Promise<void> => {
  try {
    const records = await pendingTaskDispatches(db, channel)
    await Promise.all(records.map(async (record) => await nudgeDevAgent(record.id)))
  } catch (error) {
    console.error('[t-board] dev agent nudge failed:', failureMessage(error))
  }
}

const wakeWithoutWatcher = (channel: string): void => {
  if (boardDeployment().watchers) {
    return
  }
  runAfterResponse(nudgePendingTasks(channel))
}

export const wakeAuthorizedDev = async (event: BoardEventView) => {
  const { message } = event
  if (!message || message.deleted) {
    return
  }
  const { channel, id, re, task } = message
  let match
  if (event.type === 'message.posted') {
    if (re === null && !mentionsDev(message.text)) {
      return
    }
    match = { messageId: id }
  } else {
    if (event.type !== 'task.ready' && event.type !== 'task.needs_changed' && event.type !== 'task.unblocked') {
      return
    }
    if (!task || task.state !== 'ready' || !isDevActorId(task.for)) {
      return
    }
    match = { epoch: task.epoch }
  }
  const ids = await pendingForEvent(db, channel, re ?? id, match)
  const results = await Promise.all(ids.map(nudgeDevAgent))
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

const nudgeDevAgent = async (id: string): Promise<boolean> => {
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
