import 'server-only'
import { createHash } from 'node:crypto'
import { experimental_getSubscription, type Experimental_McpSubscription } from '@vercel/connect/mcp'
import { and, eq, notInArray } from 'drizzle-orm'
import { boardName } from '@/lib/board/connection'
import { db } from '@/lib/db'
import { mcpEventSource } from '@/lib/db/schema'
import { MCP_RESOURCE_URL } from '../config'
import { loadMember } from '../member'

export const MESSAGE_POSTED = 'messageboard.message.posted'
export const EVENTS_PATH = '/api/board/events'
export const VERCEL_MCP = 'https://mcp.vercel.com'

export function eventConfig() {
  const connector = process.env.BOARD_EVENTS_CONNECTOR?.trim()
  const teamId = process.env.BOARD_EVENTS_TEAM_ID?.trim() || process.env.VERCEL_ORG_ID?.trim()
  if (!connector || !teamId) return null
  const board = boardName()
  const environment = process.env.VERCEL_TARGET_ENV ?? process.env.VERCEL_ENV
  const branch = process.env.VERCEL_ENV === 'preview' ? process.env.VERCEL_GIT_COMMIT_REF : undefined
  const projectId = process.env.VERCEL_PROJECT_ID
  const key = createHash('sha256')
    .update(JSON.stringify([MCP_RESOURCE_URL, projectId, environment, branch, connector, teamId, board]))
    .digest('hex')
  return { key, connector, teamId, board, projectId, environment }
}

export type EventConfig = NonNullable<ReturnType<typeof eventConfig>>
export type EventSource = typeof mcpEventSource.$inferSelect

export async function savedSource(config: EventConfig): Promise<EventSource | null> {
  const [source] = await db.select().from(mcpEventSource).where(eq(mcpEventSource.key, config.key))
  return source ?? null
}

export async function sourceIsActive(source: EventSource | null) {
  if (source?.status !== 'active' || !source.subscriptionId || !source.connectorId) return false
  if (source.expiresAt && source.expiresAt.getTime() <= Date.now()) return false
  const admin = await loadMember(source.ownerId)
  return admin.ok && admin.member.onboarded && admin.member.isAdmin
}

export async function activeSourceId() {
  const config = eventConfig()
  if (!config) return null
  const source = await resolvedSource(config)
  return source && (await sourceIsActive(source)) ? source.subscriptionId : null
}

export function subjectFor(ownerId: string) {
  return { type: 'user' as const, id: ownerId }
}

export function sourceLookup(source: EventSource) {
  if (!source.subscriptionId) throw new Error('Unbound source')
  return { id: source.subscriptionId, expectedSubject: subjectFor(source.ownerId) }
}

export async function recordSource(config: EventConfig, source: EventSource, remote: Experimental_McpSubscription) {
  if (
    remote.subject.type !== 'user' ||
    remote.subject.id !== source.ownerId ||
    (config.projectId && remote.projectId !== config.projectId) ||
    (config.environment && remote.environment !== config.environment) ||
    remote.name !== MESSAGE_POSTED ||
    remote.destination.path !== EVENTS_PATH ||
    remote.arguments.team_id !== config.teamId ||
    remote.arguments.board !== config.board ||
    (source.subscriptionId && source.subscriptionId !== remote.id) ||
    (source.connectorId && source.connectorId !== remote.connectorId)
  ) {
    throw new Error('Unexpected Connect subscription')
  }
  const cleanup = remote.status === 'stopped' && (remote.cleanupStatus === 'pending' || remote.cleanupStatus === 'exhausted')
  const [saved] = await db
    .update(mcpEventSource)
    .set({
      connectorId: remote.connectorId,
      subscriptionId: remote.id,
      status: cleanup ? 'stopping' : remote.status,
      expiresAt: remote.expiresAt ? new Date(remote.expiresAt) : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(mcpEventSource.key, config.key),
        eq(mcpEventSource.intentId, source.intentId),
        notInArray(mcpEventSource.status, ['stopping', 'stopped']),
      ),
    )
    .returning()
  return saved ?? null
}

export async function resolvedSource(config: EventConfig, inspect = experimental_getSubscription) {
  const local = await savedSource(config)
  if (local?.status !== 'pending') return local
  const remote = await inspect(config.connector, sourceLookup(local), { timeout: 5000 })
  return recordSource(config, local, remote)
}
