import 'server-only'
import { randomUUID } from 'node:crypto'
import { NoValidTokenError, startAuthorization, UserAuthorizationRequiredError } from '@vercel/connect'
import {
  experimental_discoverEvents,
  experimental_getSubscription,
  experimental_listEventTypes,
  experimental_subscribe,
  experimental_unsubscribe,
} from '@vercel/connect/mcp'
import { and, eq } from 'drizzle-orm'
import { APP_URL } from '@/lib/app-url'
import { db } from '@/lib/db'
import { mcpEventSource as sources } from '@/lib/db/schema'
import { loadMember } from '../member'
import { terminateSource } from './queue'
import {
  eventConfig,
  EVENTS_PATH,
  MESSAGE_POSTED,
  recordSource,
  savedSource,
  sourceLookup,
  subjectFor,
  VERCEL_MCP,
  type EventConfig,
} from './source'

const connect = {
  authorize: startAuthorization,
  discover: experimental_discoverEvents,
  catalog: experimental_listEventTypes,
  subscribe: experimental_subscribe,
  inspect: experimental_getSubscription,
  stop: experimental_unsubscribe,
  terminate: terminateSource,
}

const finished = ['stopped', 'expired', 'failed']

async function startIntent(config: EventConfig, ownerId: string) {
  const values = { key: config.key, ownerId, intentId: randomUUID(), status: 'starting' }
  return db.transaction(async (tx) => {
    await tx.insert(sources).values(values).onConflictDoNothing()
    const [existing] = await tx.select().from(sources).where(eq(sources.key, config.key)).for('update')
    if (!finished.includes(existing.status)) return existing
    const [reset] = await tx
      .update(sources)
      .set({
        ...values,
        connectorId: null,
        subscriptionId: null,
        expiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(sources.key, config.key))
      .returning()
    return reset
  })
}

export type EventAction = 'start' | 'check' | 'stop'
export type SourceResult = { status: string; url?: string }

export async function manageSource(userId: string, action: EventAction, provider = connect): Promise<SourceResult> {
  const config = eventConfig()
  const admin = await loadMember(userId)
  if (!config || !admin.ok || !admin.member.onboarded || !admin.member.isAdmin) throw new Error('Forbidden')
  const { connector } = config
  let source = await savedSource(config)
  if (action === 'stop') {
    if (!source?.subscriptionId || source.status === 'stopped') return { status: source?.status ?? 'stopped' }
    const match = and(eq(sources.key, config.key), eq(sources.intentId, source.intentId))
    await db.update(sources).set({ status: 'stopping', updatedAt: new Date() }).where(match)
    const result = await provider.stop(connector, sourceLookup(source))
    await provider.terminate(source.subscriptionId)
    const status = result.cleanupStatus === 'pending' || result.cleanupStatus === 'exhausted' ? 'stopping' : 'stopped'
    await db.update(sources).set({ status, updatedAt: new Date() }).where(match)
    return { status }
  }

  const tokenParams = { subject: subjectFor(userId) }
  const authorize = async () => {
    const { url } = await provider.authorize(connector, tokenParams, { callbackUrl: `${APP_URL}/settings/agents` })
    return { status: 'needs_auth', url }
  }
  try {
    if (source && !finished.includes(source.status) && source.subscriptionId) {
      if (source.ownerId !== userId || source.status === 'stopping') return { status: 'stopping' }
      const remote = await provider.inspect(connector, sourceLookup(source))
      const saved = await recordSource(config, source, remote)
      if (saved?.status === 'needs_auth') return authorize()
      if (finished.includes(remote.status)) await provider.terminate(source.subscriptionId)
      return { status: saved?.status ?? 'stopped' }
    }
    if (action !== 'start') return { status: source?.status ?? 'stopped' }
    const scope = { tokenParams, mcpUrl: VERCEL_MCP }
    const discovery = await provider.discover(connector, scope)
    if (discovery.status === 'needs_auth') return authorize()
    if (discovery.status !== 'supported') return { status: discovery.status }

    // Generic event support is insufficient. Board events depend on the authorizing
    // account, the client and the root Vercel MCP endpoint.
    const seen = new Set<string>()
    let cursor: string | undefined
    for (;;) {
      const { events, nextCursor } = await provider.catalog(connector, { ...scope, cursor })
      if (events.some((event) => event.name === MESSAGE_POSTED && event.delivery.includes('webhook'))) break
      if (!nextCursor) return { status: 'unsupported' }
      if (seen.has(nextCursor)) return { status: 'unavailable' }
      seen.add(nextCursor)
      cursor = nextCursor
    }

    // One idempotency key per explicit activation, shared by retries and concurrent clicks.
    source = await startIntent(config, userId)
    if (source.status !== 'starting' || source.ownerId !== userId) return { status: source.status }
    const remote = await provider.subscribe(connector, {
      ...scope,
      name: MESSAGE_POSTED,
      arguments: { team_id: config.teamId, board: config.board },
      destination: { path: EVENTS_PATH },
      idempotencyKey: source.intentId,
      ttlMs: null,
    })
    const saved = await recordSource(config, source, remote)
    if (saved?.status === 'needs_auth') return authorize()
    return { status: saved?.status ?? 'stopped' }
  } catch (error) {
    if (error instanceof UserAuthorizationRequiredError || error instanceof NoValidTokenError) return authorize()
    throw error
  }
}
