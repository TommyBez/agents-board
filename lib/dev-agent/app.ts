import 'server-only'
import type { BoardEventView, MessageView, TaskView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'
import { runAfterResponse } from '@/lib/after-response'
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

// Dev as the web app sees it: the administrator authorizes work, task changes withdraw it, and Board
// events wake it. The agent checks the current administrator, the channel and the message again on
// receipt, so a stored dispatch authorizes one delivery and never more.

interface DevAuthor {
  isAdmin: boolean
  userId: string
}

/** Whether a message starts Dev: the administrator mentions Dev, or replies in a thread already opened to Dev. */
export async function startsDev(author: DevAuthor, message: Pick<MessageView, 'text' | 're' | 'channel'>): Promise<boolean> {
  if (!author.isAdmin) return false
  if (mentionsDev(message.text)) return true
  return !!message.re && isThreadAuthorized(pool, { adminUserId: author.userId, threadId: message.re, channel: message.channel })
}

/** Call after the app posts a message. Only the administrator's messages can open a thread to Dev. */
export async function devMessagePosted(author: DevAuthor, message: MessageView): Promise<void> {
  const thread = { adminUserId: author.userId, threadId: message.re ?? message.id, channel: message.channel }
  try {
    if (!(await startsDev(author, message))) return
    if (mentionsDev(message.text)) await authorizeThread(pool, thread)
    const record = await createDispatch(pool, { ...thread, kind: 'message', messageId: message.id })
    // Board can notify the watcher before authorization commits. Both paths use
    // the same single-use dispatch and the same Eve idempotency key.
    if (record) runAfterResponse(nudgeDevAgent(record.id))
  } catch (error) {
    // The message has already been posted.
    console.error('[bacheca] dev agent authorization failed:', error)
  }
}

export interface DevTaskChange {
  /** The task before the write, or null for a task the write created. */
  before: MessageView | null
  /** The task as Board returned it after the write. */
  after: MessageView
  /** The administrator who handed the task to Dev with this write: an assignment, a retry or a new task. */
  handedBy?: string
}

/**
 * Call after every task write the app makes. It authorizes a handoff to Dev, withdraws work taken
 * away from Dev, and wakes Dev's tasks the write made ready where Board runs no watchers.
 */
export async function devTaskChanged({ before, after, handedBy }: DevTaskChange): Promise<void> {
  const task = after.task
  if (handedBy && task && isDevActorId(task.for)) await authorizeDevTask(handedBy, { ...after, task })
  else if (isDevActorId(before?.task?.for) && !(task && isDevActorId(task.for) && !isFinished(task.state))) {
    await withdrawDevTask(after.id, task && isFinished(task.state) ? `task ${task.state}` : 'task reassigned')
  }
  wakeWithoutWatcher(after.channel)
}

/** A step of devTaskChanged: the administrator's handoff of a task Board has reserved for Dev. */
export async function authorizeDevTask(adminUserId: string, root: MessageView & { task: TaskView }): Promise<void> {
  const thread = { adminUserId, threadId: root.id, channel: root.channel }
  await authorizeThread(pool, thread)
  // A new handoff renews an earlier authorization of the same epoch that failed, expired or was refused.
  await retryTaskDispatch(pool, root.id, root.task.epoch)
  const record = await createDispatch(pool, { ...thread, kind: 'task', messageId: root.id, taskEpoch: root.task.epoch })
  if (!record) return
  if (root.task.state === 'ready') runAfterResponse(nudgeDevAgent(record.id))
  if (root.task.state === 'waiting') {
    // The dependency can complete between the Board write and createDispatch.
    // Once the dispatch exists a later transition belongs to the watcher.
    runAfterResponse(checkReadiness(root.id, root.task.epoch, record.id))
  }
}

/** A step of devTaskChanged: the task left Dev, so its pending handoffs, claims and publications lapse. */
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
    console.warn('[bacheca] could not check pending Dev task:', error instanceof Error ? error.message : error)
  }
}

// An explicit remote BOARD_URL on a serverless deployment cannot run SDK tails,
// so the app's own task writes are the only wake-up there.
function wakeWithoutWatcher(channel: string): void {
  if (boardDeployment().watchers) return
  const nudges = pendingTaskDispatches(pool, channel).then((records) => Promise.all(records.map((record) => nudgeDevAgent(record.id))))
  runAfterResponse(nudges.catch((error: unknown) => console.error('[bacheca] dev agent nudge failed:', error)))
}

/** The Board watcher's subscriber. An event may wake a previously authorized dispatch; it never grants one. */
export async function wakeAuthorizedDev(event: BoardEventView) {
  const message = event.message
  if (!message || message.deleted) return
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

// On Vercel the deployment's own URL, so the call never leaves this deployment (never a Host header);
// locally the dev server, which proxies /eve/v1/* to the agent.
function agentOrigin(): string {
  if (!boardDeployment().hosted) return `http://localhost:${process.env.PORT ?? 3000}`
  if (!process.env.VERCEL_URL) throw new Error('Missing Eve deployment origin')
  return `https://${process.env.VERCEL_URL}`
}

async function authHeaders(): Promise<Record<string, string>> {
  // Locally there is no deployment identity: the route lets the dev server through, and the record is the authority.
  if (!boardDeployment().hosted) return {}
  const token = await getVercelOidcToken()
  // Bearer for the agent's route auth; the trusted-OIDC header passes Deployment Protection.
  return { authorization: `Bearer ${token}`, 'x-vercel-trusted-oidc-idp-token': token }
}

/** Tells the agent a record is waiting. Never throws: a lost nudge is picked up by the agent's recovery schedule. */
async function nudgeDevAgent(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${agentOrigin()}${DISPATCH_PATH}`, {
      method: 'POST',
      headers: { ...(await authHeaders()), 'content-type': 'application/json' },
      body: nudgeBody(id),
      signal: AbortSignal.timeout(NUDGE_TIMEOUT_MS),
      redirect: 'manual',
      cache: 'no-store',
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      console.warn(`[bacheca] dev agent dispatch ${id} answered ${response.status}: ${detail.slice(0, 300)}`)
    }
    return response.ok
  } catch (error) {
    console.warn(`[bacheca] dev agent dispatch ${id} failed:`, error instanceof Error ? error.message : error)
    return false
  }
}
