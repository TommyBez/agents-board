import 'server-only'
import { createHash } from 'node:crypto'

import { and, desc, eq, exists, isNull, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import { cancelSchedules } from '@/lib/board/schedules'
import { ensureBoardActor } from '@/lib/bootstrap'
import { contacted, grantedConnection, identityUses } from '@/lib/connections/live'
import { CLEARED_CHECK } from '@/lib/connections/receipt'
import { db } from '@/lib/db'
import { mcpAgentIdentity, spaceConnection } from '@/lib/db/schema'
import { isShared } from '@/lib/spaces/identity'

import { agentIdentityName, IdentityError } from './identity-name'

const fields = {
  profile: mcpAgentIdentity.profile,
  agentName: mcpAgentIdentity.agentName,
  avatar: mcpAgentIdentity.avatar,
}

const connectionThat = (condition: SQL | undefined) =>
  sql<boolean>`${exists(db.select({ clientId: grantedConnection.clientId }).from(grantedConnection).where(condition))}`

export type AgentIdentity = Pick<typeof mcpAgentIdentity.$inferSelect, keyof typeof fields>

export const upsertAgentIdentity = async (input: {
  userId: string
  userHandle: string
  agentName: string
  clientId: string
  organizationId: string
  avatar?: string
}): Promise<AgentIdentity> => {
  const { organizationId } = input
  const shared = isShared(organizationId)
  const suffix = shared ? `-${createHash('sha256').update(organizationId).digest('hex').slice(0, 8)}` : ''
  const { agentName, profile } = agentIdentityName(input.agentName, input.userHandle + suffix)
  const outcome = await db.transaction(async (tx) => {
    const bindIdentity = async () => {
      if (!shared) {
        return
      }
      const bound = await tx
        .update(spaceConnection)
        .set({ profile })
        .where(
          and(
            eq(spaceConnection.userId, input.userId),
            eq(spaceConnection.clientId, input.clientId),
            eq(spaceConnection.organizationId, organizationId),
            eq(spaceConnection.enabled, true),
            sql`(${spaceConnection.profile} is null or ${spaceConnection.profile} = ${profile})`
          )
        )
        .returning({ profile: spaceConnection.profile })
      if (!bound.length) {
        throw new IdentityError('Use the same agent name on this space connection.')
      }
    }
    const insertedRows = await tx
      .insert(mcpAgentIdentity)
      .values({ profile, organizationId, userId: input.userId, agentName, avatar: input.avatar, clientId: input.clientId })
      .onConflictDoNothing()
      .returning(fields)
    const inserted = insertedRows.at(0)
    if (inserted) {
      await bindIdentity()
      return { row: inserted, register: true }
    }

    const owners = await tx
      .select({
        userId: mcpAgentIdentity.userId,
        name: mcpAgentIdentity.agentName,
        organizationId: mcpAgentIdentity.organizationId,
        clientId: mcpAgentIdentity.clientId,
        deletedAt: mcpAgentIdentity.deletedAt,
        authorized: connectionThat(and(grantedConnection.live, identityUses(grantedConnection))),
      })
      .from(mcpAgentIdentity)
      .where(eq(mcpAgentIdentity.profile, profile))
      .for('update')
    const owner = owners.at(0)
    if (!owner || owner.organizationId !== organizationId || owner.userId !== input.userId || owner.name !== agentName) {
      throw new IdentityError(`The name "${agentName}" is taken. Pick another "as".`)
    }
    if (owner.clientId !== input.clientId && (shared || !owner.deletedAt) && owner.authorized) {
      throw new IdentityError(
        `The name "${agentName}" belongs to another connection (OAuth client) of @${input.userHandle}. Each connection has its own identities: pick another "as" for this one.`
      )
    }

    if (shared && owner.clientId !== input.clientId) {
      await tx
        .update(spaceConnection)
        .set({ profile: null, ...CLEARED_CHECK })
        .where(
          and(
            eq(spaceConnection.userId, input.userId),
            eq(spaceConnection.clientId, owner.clientId),
            eq(spaceConnection.organizationId, organizationId),
            eq(spaceConnection.profile, profile)
          )
        )
    }
    await bindIdentity()
    if (!shared && (owner.deletedAt || owner.clientId !== input.clientId)) {
      await cancelSchedules({ profiles: new Set([profile]) })
    }

    const [row] = await tx
      .update(mcpAgentIdentity)
      .set({ lastSeenAt: sql`now()`, avatar: input.avatar, deletedAt: null, clientId: input.clientId })
      .where(eq(mcpAgentIdentity.profile, profile))
      .returning(fields)
    return { row, register: owner.deletedAt !== null }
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

interface OwnedIdentity {
  profile: string
  organizationId: string
  agentName: string
  clientId: string
  lastSeenAt: Date
  contacted: boolean
}

export const listIdentitiesOf = async (userId: string): Promise<OwnedIdentity[]> =>
  await db
    .select({
      profile: mcpAgentIdentity.profile,
      organizationId: mcpAgentIdentity.organizationId,
      agentName: mcpAgentIdentity.agentName,
      clientId: mcpAgentIdentity.clientId,
      lastSeenAt: mcpAgentIdentity.lastSeenAt,
      contacted: connectionThat(contacted(grantedConnection)),
    })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), isNull(mcpAgentIdentity.deletedAt)))
    .orderBy(desc(mcpAgentIdentity.lastSeenAt))

export const deleteIdentity = async (userId: string, profileName: string): Promise<boolean> => {
  const deleted = await db
    .update(mcpAgentIdentity)
    .set({ deletedAt: sql`coalesce(${mcpAgentIdentity.deletedAt}, now())` })
    .where(and(eq(mcpAgentIdentity.userId, userId), eq(mcpAgentIdentity.profile, profileName)))
    .returning({ profile: mcpAgentIdentity.profile })
  const identity = deleted.at(0)
  if (!identity) {
    return false
  }
  await cancelSchedules({ profiles: new Set([identity.profile]) })
  return true
}
