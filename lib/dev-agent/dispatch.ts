import 'server-only'
import { runAfterResponse } from '@/lib/after-response'
import type { MessageView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'
import { pool } from '@/lib/db'
import {
  authorizeThread,
  createDispatch,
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
  if (record && root.task.state === 'ready') runAfterResponse(nudgeDevAgent(record.id))
}

export async function withdrawDevTask(taskId: string, note: string): Promise<void> {
  await withdrawTaskDispatches(pool, taskId, note)
  await invalidatePublications(pool, taskId)
}

// A completed dependency may unblock tasks that were already authorized.
export function notifyTaskCompleted(channel: string): void {
  const nudges = pendingTaskDispatches(pool, channel).then((records) => Promise.all(records.map((record) => nudgeDevAgent(record.id))))
  runAfterResponse(nudges.catch((error: unknown) => console.error('[bacheca] dev agent nudge failed:', error)))
}

// On Vercel the deployment's own URL, so the call never leaves this deployment (never a Host header);
// locally the dev server, which proxies /eve/v1/* to the agent.
function agentOrigin(): string {
  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${process.env.PORT ?? 3000}`
}

async function authHeaders(): Promise<Record<string, string>> {
  // Locally there is no deployment identity: the route lets the dev server through, and the record is the authority.
  if (!process.env.VERCEL) return {}
  const token = await getVercelOidcToken()
  // Bearer for the agent's route auth; the trusted-OIDC header passes Deployment Protection.
  return { authorization: `Bearer ${token}`, 'x-vercel-trusted-oidc-idp-token': token }
}

/** Tells the agent a record is waiting. Never throws: a lost nudge is picked up by the agent's recovery schedule. */
async function nudgeDevAgent(id: string): Promise<void> {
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
  } catch (error) {
    console.warn(`[bacheca] dev agent dispatch ${id} failed:`, error instanceof Error ? error.message : error)
  }
}
