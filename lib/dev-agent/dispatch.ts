import 'server-only'
import { after } from 'next/server'
import type { MessageView } from '@vercel/board'
import { getVercelOidcToken } from '@vercel/oidc'
import { pool } from '@/lib/db'
import {
  authorizeThread,
  createDispatch,
  pendingTaskDispatches,
  retryFailedTaskDispatch,
  threadAuthorization,
  withdrawTaskDispatches,
  type DispatchRecord,
} from './records'
import { invalidatePublications } from './publications'
import { team } from '@/lib/board'

// The web app's side of the developer agent's authority (lib/dev-agent/records.ts). Every function
// here writes an authorization and must be called only after the caller's session check said they are
// the administrator. The HTTP nudge then carries only the record's ID: the agent re-reads the record,
// the board and the database before it acts, and never acts on the same record twice.

const TIMEOUT_MS = 30_000

/** The admin wrote a message: @dev opens the thread to Dev; a reply continues only a thread opened before. */
export async function authorizeDevMessage(input: {
  adminUserId: string
  messageId: string
  threadId: string
  channel: string
  mentionsDev: boolean
}): Promise<DispatchRecord | null> {
  if (input.mentionsDev) {
    await authorizeThread(pool, { threadId: input.threadId, channel: input.channel, adminUserId: input.adminUserId })
  } else {
    const opened = await threadAuthorization(pool, input.threadId)
    if (!opened || opened.channel !== input.channel) return null
  }
  return createDispatch(pool, { kind: 'message', adminUserId: input.adminUserId, messageId: input.messageId, threadId: input.threadId, channel: input.channel })
}

/** The admin gave Dev a task at this epoch: it runs once, when it's ready. */
export async function authorizeDevTask(input: { adminUserId: string; taskId: string; channel: string; epoch: number }): Promise<DispatchRecord | null> {
  await authorizeThread(pool, { threadId: input.taskId, channel: input.channel, adminUserId: input.adminUserId })
  return createDispatch(pool, {
    kind: 'task',
    adminUserId: input.adminUserId,
    messageId: input.taskId,
    threadId: input.taskId,
    channel: input.channel,
    taskEpoch: input.epoch,
  })
}

/** The task left Dev (cancelled, completed by hand, reassigned): what was authorized or prepared for it never runs. */
export async function withdrawDevTask(taskId: string, note: string): Promise<void> {
  await withdrawTaskDispatches(pool, taskId, note)
  await invalidatePublications(pool, taskId)
}

/** Authorizes Dev's task as it is now (created, assigned to Dev, reopened, retried) and nudges the agent when it's ready. */
export async function startDevTask(adminUserId: string, root: MessageView): Promise<void> {
  if (!root.task) return
  const record = await authorizeDevTask({ adminUserId, taskId: root.id, channel: root.channel, epoch: root.task.epoch })
  if (record && root.task.state === 'ready') after(nudgeDevAgent(record.id))
}

/** The admin's retry of a ready Dev task: a delivery that gave up is tried again from the start. */
export async function retryReadyDevTask(adminUserId: string, root: MessageView): Promise<void> {
  if (!root.task) return
  await retryFailedTaskDispatch(pool, root.id, root.task.epoch)
  await startDevTask(adminUserId, root)
}

/** Takes a task away from Dev (web reassignment and MCP assign_task): withdrawn, and no longer reserved for it on the board. */
export async function takeTaskFromDev(taskId: string, note: string): Promise<void> {
  await withdrawDevTask(taskId, note)
  await team.tasks.assign(taskId, null)
}

/**
 * A task completed in this channel, so Dev's tasks that waited on it may be ready. Only records the
 * admin already wrote are nudged, and the agent checks each one: this starts nothing new.
 */
export async function nudgeWaitingDevTasks(channel: string): Promise<void> {
  const records = await pendingTaskDispatches(pool, channel)
  await Promise.all(records.map((record) => nudgeDevAgent(record.id)))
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
export async function nudgeDevAgent(id: string): Promise<void> {
  try {
    const response = await fetch(`${agentOrigin()}/eve/v1/bacheca/dispatch`, {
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
