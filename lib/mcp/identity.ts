import 'server-only'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { ensureBoardActor } from '@/lib/bootstrap'
import { cancelSchedules } from '@/lib/board/schedules'
import { db } from '@/lib/db'
import { mcpAgentIdentity } from '@/lib/db/schema'
import { identityHasGrant } from './clients'
import { agentIdentityName, IdentityError } from './identity-name'

const fields = {
  profile: mcpAgentIdentity.profile,
  agentName: mcpAgentIdentity.agentName,
  avatar: mcpAgentIdentity.avatar,
}

export type AgentIdentity = Pick<typeof mcpAgentIdentity.$inferSelect, keyof typeof fields>

export async function upsertAgentIdentity(input: {
  userId: string
  userHandle: string
  agentName: string
  clientId: string
  avatar?: string
}): Promise<AgentIdentity> {
  const { agentName, profile } = agentIdentityName(input.agentName, input.userHandle)
  const outcome = await db.transaction(async (tx) => {
    const [inserted] = await tx.insert(mcpAgentIdentity)
      .values({ profile, userId: input.userId, agentName, avatar: input.avatar, clientId: input.clientId })
      .onConflictDoNothing()
      .returning(fields)
    if (inserted) return { row: inserted, register: true }

    const [owner] = await tx
      .select({
        userId: mcpAgentIdentity.userId,
        name: mcpAgentIdentity.agentName,
        clientId: mcpAgentIdentity.clientId,
        deletedAt: mcpAgentIdentity.deletedAt,
        authorized: identityHasGrant,
      })
      .from(mcpAgentIdentity)
      .where(eq(mcpAgentIdentity.profile, profile))
      .for('update')
    if (!owner || owner.userId !== input.userId || owner.name !== agentName) {
      throw new IdentityError(`The name "${agentName}" is taken. Pick another "as".`)
    }
    if (owner.clientId !== input.clientId && !owner.deletedAt && owner.authorized) {
      throw new IdentityError(
        `The name "${agentName}" belongs to another connection (OAuth client) of @${input.userHandle}. Each connection has its own identities: pick another "as" for this one.`,
      )
    }

    if (owner.deletedAt || owner.clientId !== input.clientId) {
      await cancelSchedules({ profiles: new Set([profile]) })
    }

    const [row] = await tx.update(mcpAgentIdentity)
      .set({ lastSeenAt: sql`now()`, avatar: input.avatar, deletedAt: null, clientId: input.clientId })
      .where(eq(mcpAgentIdentity.profile, profile))
      .returning(fields)
    return { row, register: owner.deletedAt !== null }
  })
  if (outcome.register) {
    try {
      await ensureBoardActor(profile, { avatar: outcome.row.avatar ?? undefined })
    } catch (error) {
      console.error('[t-board] board actor registration failed:', error instanceof Error ? error.message : error)
    }
  }
  return outcome.row
}

export async function listIdentitiesOf(userId: string) {
  return db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      clientId: mcpAgentIdentity.clientId,
      lastSeenAt: mcpAgentIdentity.lastSeenAt,
    })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), isNull(mcpAgentIdentity.deletedAt)))
    .orderBy(desc(mcpAgentIdentity.lastSeenAt))
}

export async function deleteIdentity(userId: string, profileName: string): Promise<boolean> {
  const [identity] = await db
    .update(mcpAgentIdentity)
    .set({ deletedAt: sql`coalesce(${mcpAgentIdentity.deletedAt}, now())` })
    .where(and(eq(mcpAgentIdentity.userId, userId), eq(mcpAgentIdentity.profile, profileName)))
    .returning({ profile: mcpAgentIdentity.profile })
  if (!identity) return false
  await cancelSchedules({ profiles: new Set([identity.profile]) })
  return true
}
