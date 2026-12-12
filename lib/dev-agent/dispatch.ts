import 'server-only'
import { runAfterResponse } from '@/lib/after-response'
import type { BoardEventView, MessageView } from '@vercel/board'
import { isDevActorId } from '@/lib/agents'
import { team } from '@/lib/board'
import { deployed, supportsWatchers } from '@/lib/board/watch'
import { getVercelOidcToken } from '@vercel/oidc'
import { pool } from '@/lib/db'
import {
  authorizeThread,
  createDispatch,
  pendingForEvent,
  pendingTaskDispatches,
  retryTaskDispatch,
  isThreadAuthorized,
  withdrawTaskDispatches,
} from './records'
import { invalidatePublications } from './publications'
import { DISPATCH_PATH, mentionsDev } from './authority'

const TIMEOUT_MS = 30_000

// Only an administrator can open a thread to Dev. A stored dispatch authorizes one delivery.
// The agent checks the current administrator, the channel and the message again on receipt.
export async function notifyDevMessage(member: { isAdmin: boolean; userId: string }, message: MessageView): Promise<void> {
  if (!member.isAdmin) return
  const thread = { adminUserId: member.userId, threadId: message.re ?? message.id, channel: message.channel }
  try {
    if (mentionsDev(message.text)) await authorizeThread(pool, thread)
    else if (!message.re || !(await isThreadAuthorized(pool, thread))) return
    const record = await createDispatch(pool, { ...thread, kind: 'message', messageId: message.id })
    // Board can notify the watcher before authorization commits. Both paths use
    // the same single-use dispatch and the same Eve idempotency key.
    if (record) runAfterResponse(nudgeDevAgent(record.id))
  } catch (error) {
    // The message has already been posted.
    console.error('[bacheca] dev agent authorization failed:', error)
  }
}

export async function startDevTask(adminUserId: string, root: MessageView, reason: 'assign' | 'retry'): Promise<void> {
  if (!root.task) throw new Error('Cannot authorize a non-task for Dev')
  const thread = { adminUserId, threadId: root.id, channel: root.channel }
  await authorizeThread(pool, thread)
  if (reason === 'retry') await retryTaskDispatch(pool, root.id, root.task.epoch)
  const record = await createDispatch(pool, { ...thread, kind: 'task', messageId: root.id, taskEpoch: root.task.epoch })
  if (!record) return
  if (root.task.state === 'ready') runAfterResponse(nudgeDevAgent(record.id))
  if (root.task.state === 'waiting') {
    // The dependency can complete between the Board write and createDispatch.
    // Once the dispatch exists a later transition belongs to the watcher.
    runAfterResponse(checkReadiness(root.id, root.task.epoch, record.id))
  }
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

export async function withdrawDevTask(taskId: string, note: string): Promise<void> {
  await withdrawTaskDispatches(pool, taskId, note)
  await invalidatePublications(pool, taskId)
}

// A Board event may wake a previously authorized dispatch. It never grants one.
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

// An explicit remote BOARD_URL on a serverless deployment cannot run SDK tails.
// Preserve the previous fast path in that configuration only.
export function notifyWithoutWatcher(channel: string): void {
  if (supportsWatchers()) return
  const nudges = pendingTaskDispatches(pool, channel).then((records) => Promise.all(records.map((record) => nudgeDevAgent(record.id))))
  runAfterResponse(nudges.catch((error: unknown) => console.error('[bacheca] dev agent nudge failed:', error)))
}

// On Vercel the deployment's own URL, so the call never leaves this deployment (never a Host header);
// locally the dev server, which proxies /eve/v1/* to the agent.
function agentOrigin(): string {
  if (!deployed()) return `http://localhost:${process.env.PORT ?? 3000}`
  if (!process.env.VERCEL_URL) throw new Error('Missing Eve deployment origin')
  return `https://${process.env.VERCEL_URL}`
}

async function authHeaders(): Promise<Record<string, string>> {
  // Locally there is no deployment identity: the route lets the dev server through, and the record is the authority.
  if (!deployed()) return {}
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
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
