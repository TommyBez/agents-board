import 'server-only'
import type { BoardEventView, MessageView, TaskView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'
import { runAfterResponse } from '@/lib/after-response'
import { SHARED_PATH } from '@/lib/spaces/model'
import { isDevActorId } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { pool } from '@/lib/db'
import { isFinished } from '@/lib/tasks/state'
import { mentionsDev } from './identity'
import { DISPATCH_PATH, nudgeBody } from './nudge'
import { invalidatePublications } from './publications'
import {
  authorizeThread,
  createDispatch,
  isThreadAuthorized,
  pendingForEvent,
  pendingTaskDispatches,
  retryTaskDispatch,
  withdrawTaskDispatches,
} from './records'
import { NUDGE_TIMEOUT_MS } from './timing'

interface DevAuthor {
  isAdmin: boolean
  userId: string
}

export async function startsDev(author: DevAuthor, message: Pick<MessageView, 'text' | 're' | 'channel'>): Promise<boolean> {
  if (!author.isAdmin || SHARED_PATH.test(message.channel)) return false
  if (mentionsDev(message.text)) return true
  return !!message.re && isThreadAuthorized(pool, { adminUserId: author.userId, threadId: message.re, channel: message.channel })
}

export async function devMessagePosted(author: DevAuthor, message: MessageView): Promise<void> {
  const thread = { adminUserId: author.userId, threadId: message.re ?? message.id, channel: message.channel }
  try {
    if (!(await startsDev(author, message))) return
    if (mentionsDev(message.text)) await authorizeThread(pool, thread)
    const record = await createDispatch(pool, { ...thread, kind: 'message', messageId: message.id })
    if (record) runAfterResponse(nudgeDevAgent(record.id))
  } catch (error) {
    console.error('[t-board] dev agent authorization failed:', error)
  }
}

export interface DevTaskChange {
  before: MessageView | null
  after: MessageView
  handedBy?: string
}

export async function devTaskChanged({ before, after, handedBy }: DevTaskChange): Promise<void> {
  if (SHARED_PATH.test(after.channel)) return
  const task = after.task
  if (handedBy && task && isDevActorId(task.for)) await authorizeDevTask(handedBy, { ...after, task })
  else if (isDevActorId(before?.task?.for) && !(task && isDevActorId(task.for) && !isFinished(task.state))) {
    await withdrawDevTask(after.id, task && isFinished(task.state) ? `task ${task.state}` : 'task reassigned')
  }
  wakeWithoutWatcher(after.channel)
}

export async function authorizeDevTask(adminUserId: string, root: MessageView & { task: TaskView }): Promise<void> {
  const thread = { adminUserId, threadId: root.id, channel: root.channel }
  await authorizeThread(pool, thread)
  await retryTaskDispatch(pool, root.id, root.task.epoch)
  const record = await createDispatch(pool, { ...thread, kind: 'task', messageId: root.id, taskEpoch: root.task.epoch })
  if (!record) return
  if (root.task.state === 'ready') runAfterResponse(nudgeDevAgent(record.id))
  if (root.task.state === 'waiting') {
    runAfterResponse(checkReadiness(root.id, root.task.epoch, record.id))
  }
}

export async function withdrawDevTask(taskId: string, note: string): Promise<void> {
  await withdrawTaskDispatches(pool, taskId, note)
  await invalidatePublications(pool, taskId)
}

async function checkReadiness(taskId: string, epoch: number, dispatchId: string) {
  try {
    const { message } = await team.thread(taskId, { limit: 1 })
    const task = message.task
    if (task?.state === 'ready' && task.epoch === epoch && isDevActorId(task.for)) await nudgeDevAgent(dispatchId)
  } catch (error) {
    console.warn('[t-board] could not check pending Dev task:', error instanceof Error ? error.message : error)
  }
}

function wakeWithoutWatcher(channel: string): void {
  if (boardDeployment().watchers) return
  const nudges = pendingTaskDispatches(pool, channel).then((records) => Promise.all(records.map((record) => nudgeDevAgent(record.id))))
  runAfterResponse(nudges.catch((error: unknown) => console.error('[t-board] dev agent nudge failed:', error)))
}

export async function wakeAuthorizedDev(event: BoardEventView) {
  const message = event.message
  if (!message || message.deleted || SHARED_PATH.test(message.channel)) return
  const { channel, id, re, task } = message
  let match
  if (event.type === 'message.posted') {
    if (!re && !mentionsDev(message.text)) return
    match = { messageId: id }
  } else {
    if (event.type !== 'task.ready' && event.type !== 'task.needs_changed' && event.type !== 'task.unblocked') return
    if (!task || task.state !== 'ready' || !isDevActorId(task.for)) return
    match = { epoch: task.epoch }
  }
  const ids = await pendingForEvent(pool, channel, re ?? id, match)
  const results = await Promise.all(ids.map(nudgeDevAgent))
  if (results.includes(false)) throw new Error('Eve did not accept the dispatch')
}

function thisDeploymentOriginNotHostHeader(): string {
  if (!boardDeployment().hosted) return `http://localhost:${process.env.PORT ?? 3000}`
  if (!process.env.VERCEL_URL) throw new Error('Missing Eve deployment origin')
  return `https://${process.env.VERCEL_URL}`
}

async function authHeaders(): Promise<Record<string, string>> {
  if (!boardDeployment().hosted) return {}
  const token = await getVercelOidcToken()
  return { authorization: `Bearer ${token}`, 'x-vercel-trusted-oidc-idp-token': token }
}

async function nudgeDevAgent(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${thisDeploymentOriginNotHostHeader()}${DISPATCH_PATH}`, {
      method: 'POST',
      headers: { ...(await authHeaders()), 'content-type': 'application/json' },
      body: nudgeBody(id),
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
    console.warn(`[t-board] dev agent dispatch ${id} failed:`, error instanceof Error ? error.message : error)
    return false
  }
}
