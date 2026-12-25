import 'server-only'
import { and, desc, eq, exists, getTableColumns, isNull, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import { DEV_AGENT, EXTERNAL_AGENT_SEPARATOR, MAX_PROFILE, SYSTEM_HANDLE } from '@/lib/agents'
import { cancelSchedules } from '@/lib/board/schedules'
import { ensureBoardActor } from '@/lib/bootstrap'
import { contacted, grantedConnection, identityUses } from '@/lib/connections/live'
import { CLEARED_CHECK } from '@/lib/connections/receipt'
import { db } from '@/lib/db'
import { mcpAgentIdentity, spaceConnection } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { isShared } from '@/lib/spaces/identity'

import { ToolError } from './errors'

export const AGENT_NAME_PATTERN = new RegExp(`^[A-Za-z][A-Za-z0-9-]{0,${MAX_PROFILE - 1}}$`, 'u')

const agentIdentityName = (name: string, userHandle: string) => {
  const agentName =
    name
      .normalize('NFD')
      .replaceAll(/\p{M}/gu, '')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replace(/^[^a-z]+/u, '')
      .slice(0, MAX_PROFILE)
      .replace(/-+$/u, '') || 'agente'

  if (agentName === DEV_AGENT.handle || agentName === SYSTEM_HANDLE) {
    throw new ToolError('invalid_as', `The name "${agentName}" is reserved on this board. Pick another "as".`)
  }

  const handle = userHandle.toLowerCase()
  const full = `${agentName}${EXTERNAL_AGENT_SEPARATOR}${handle}`
  if (full.length <= MAX_PROFILE) {
    return { agentName, profile: full }
  }

  const suffix = digestOf(`${agentName}\n${handle}`).slice(0, 6)
  const handlePart = handle.slice(0, 12).replace(/-+$/u, '')
  const agentPart = agentName.slice(0, MAX_PROFILE - 3 - suffix.length - handlePart.length).replace(/-+$/u, '')
  return { agentName, profile: `${agentPart}${EXTERNAL_AGENT_SEPARATOR}${handlePart}-${suffix}` }
}

const connectionThat = (condition: SQL | undefined) =>
  sql<boolean>`${exists(db.select({ clientId: grantedConnection.clientId }).from(grantedConnection).where(condition))}`

export const upsertAgentIdentity = async (input: {
  userId: string
  userHandle: string
  agentName: string
  clientId: string
  organizationId: string
  avatar?: string
}) => {
  const { organizationId } = input
  const shared = isShared(organizationId)
  const suffix = shared ? `-${digestOf(organizationId).slice(0, 8)}` : ''
  const { agentName, profile } = agentIdentityName(input.agentName, input.userHandle + suffix)
  const inSpace = and(eq(spaceConnection.userId, input.userId), eq(spaceConnection.organizationId, organizationId))
  const outcome = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(mcpAgentIdentity)
      .values({ profile, organizationId, userId: input.userId, agentName, clientId: input.clientId })
      .onConflictDoNothing()
    const owners = await tx
      .select({
        ...getTableColumns(mcpAgentIdentity),
        authorized: connectionThat(and(grantedConnection.live, identityUses(grantedConnection))),
      })
      .from(mcpAgentIdentity)
      .where(eq(mcpAgentIdentity.profile, profile))
      .for('update')
    const owner = owners.at(0)
    if (!owner || owner.organizationId !== organizationId || owner.userId !== input.userId || owner.agentName !== agentName) {
      throw new ToolError('invalid_as', `The name "${agentName}" is taken. Pick another "as".`)
    }
    const moved = owner.clientId !== input.clientId
    if (moved && (shared || !owner.deletedAt) && owner.authorized) {
      throw new ToolError(
        'invalid_as',
        `The name "${agentName}" belongs to another connection (OAuth client) of @${input.userHandle}. Each connection has its own identities: pick another "as" for this one.`
      )
    }

    if (shared && moved) {
      await tx
        .update(spaceConnection)
        .set({ profile: null, ...CLEARED_CHECK })
        .where(and(inSpace, eq(spaceConnection.clientId, owner.clientId), eq(spaceConnection.profile, profile)))
    }
    if (shared) {
      const free = sql`(${spaceConnection.profile} is null or ${spaceConnection.profile} = ${profile})`
      const bound = await tx
        .update(spaceConnection)
        .set({ profile })
        .where(and(inSpace, eq(spaceConnection.clientId, input.clientId), eq(spaceConnection.enabled, true), free))
      if (bound.rowCount === 0) {
        throw new ToolError('invalid_as', 'Use the same agent name on this space connection.')
      }
    } else if (owner.deletedAt || moved) {
      await cancelSchedules({ profiles: new Set([profile]) })
    }

    const [row] = await tx
      .update(mcpAgentIdentity)
      .set({ lastSeenAt: sql`now()`, avatar: input.avatar, deletedAt: null, clientId: input.clientId })
      .where(eq(mcpAgentIdentity.profile, profile))
      .returning()
    return { row, register: inserted.rowCount === 1 || owner.deletedAt !== null }
  })
  if (outcome.register && !shared) {
    try {
      await ensureBoardActor(profile, { avatar: outcome.row.avatar ?? undefined })
    } catch (error) {
      console.error('[t-board] board actor registration failed:', error instanceof Error ? error.message : error)
    }
  }
  return outcome.row
}

export const listIdentitiesOf = async (userId: string) =>
  await db
    .select({ ...getTableColumns(mcpAgentIdentity), contacted: connectionThat(contacted(grantedConnection)) })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), isNull(mcpAgentIdentity.deletedAt)))
    .orderBy(desc(mcpAgentIdentity.lastSeenAt))

export const deleteIdentity = async (userId: string, profile: string): Promise<boolean> => {
  const { rowCount } = await db
    .update(mcpAgentIdentity)
    .set({ deletedAt: sql`coalesce(${mcpAgentIdentity.deletedAt}, now())` })
    .where(and(eq(mcpAgentIdentity.userId, userId), eq(mcpAgentIdentity.profile, profile)))
  if (rowCount === 0) {
    return false
  }
  await cancelSchedules({ profiles: new Set([profile]) })
  return true
}
