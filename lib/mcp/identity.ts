import 'server-only'
import { createHash } from 'node:crypto'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { SYSTEM_HANDLE, isBuiltInAgent } from '@/lib/agents'
import { ensureBoardActor } from '@/lib/board-actors'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile } from '@/lib/db/schema'
import { cancelAgentSchedules } from './revocation'

/** Board profile names: a letter first, then up to 31 lowercase letters, digits and hyphens. */
const PROFILE_MAX = 32

/** What an agent may call itself with "as": Board's profile rules (case is kept for display only). */
export const AGENT_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9-]{0,31}$/

export const DEFAULT_AGENT_NAME = 'agente'

/** Lowercase slug of a declared or client-supplied name, usable as the agent part of a profile. */
export function normalizeAgentName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, PROFILE_MAX)
    .replace(/-+$/, '')
  return slug || DEFAULT_AGENT_NAME
}

function shortHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 6)
}

/**
 * The Board profile an external agent writes as: `<agent>--<user handle>`, e.g. `claude--tommaso`.
 * People's handles never contain "--", so the two can't collide. Too long for Board's 32 characters,
 * both parts are cut and a hash of the full pair keeps it unique and deterministic.
 */
export function profileNameFor(agentName: string, userHandle: string): string {
  const agent = normalizeAgentName(agentName)
  const handle = userHandle.toLowerCase()
  const full = `${agent}--${handle}`
  if (full.length <= PROFILE_MAX) return full
  const hash = shortHash(`${agent}\n${handle}`)
  // agent + "--" + handle + "-" + hash fits in 32: 23 characters for the two names.
  const handlePart = handle.slice(0, Math.min(handle.length, 12)).replace(/-+$/, '')
  const agentPart = agent.slice(0, 23 - handlePart.length).replace(/-+$/, '')
  return `${agentPart}--${handlePart}-${hash}`
}

// drizzle wraps driver errors; the Postgres code is on the error or its cause.
function pgCode(error: unknown): string | undefined {
  for (let current = error; typeof current === 'object' && current !== null; current = (current as { cause?: unknown }).cause) {
    if ('code' in current && typeof current.code === 'string') return current.code
  }
  return undefined
}

export interface AgentIdentity {
  profile: string
  agentName: string
  avatar: string | null
}

export class IdentityError extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

async function clientStillAuthorized(tx: Tx, userId: string, clientId: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`select 1 from "oauthConsent" where "userId" = ${userId} and "clientId" = ${clientId} limit 1`)
  return rows.length > 0
}

/**
 * The identity an MCP client writes as for this user, created on first use. An identity belongs to one
 * person and one OAuth client: another client of the same person that asks for the same name is refused
 * (two connections the person authorized separately must not edit each other's messages or settle each
 * other's claims), unless the owning client was revoked or the identity was deleted, in which case the
 * asking client takes it over. Using an identity never changes who owns it: a call only records when it
 * was last seen, and a write's avatar.
 */
export async function upsertAgentIdentity(input: { userId: string; userHandle: string; agentName: string; clientId: string; avatar?: string | null }): Promise<AgentIdentity> {
  const agentName = normalizeAgentName(input.agentName)
  // "dev via @someone" would pass for the built-in agent, "bacheca via @someone" for the system.
  if (isBuiltInAgent(agentName) || agentName === SYSTEM_HANDLE) {
    throw new IdentityError(`The name "${agentName}" is reserved on this board. Pick another "as".`)
  }
  const profileName = profileNameFor(agentName, input.userHandle)

  // Handles from before the current rules could contain "--": never write as a person.
  const [person] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, profileName)).limit(1)
  if (person) throw new IdentityError(`The name "${agentName}" can't be used: it matches a person's handle. Pick another "as".`)

  const claim = () =>
    db.transaction(async (tx) => {
      const [existing] = await tx.select().from(mcpAgentIdentity).where(eq(mcpAgentIdentity.profile, profileName)).for('update').limit(1)
      if (!existing) {
        const [row] = await tx
          .insert(mcpAgentIdentity)
          .values({ profile: profileName, userId: input.userId, agentName, avatar: input.avatar ?? null, clientId: input.clientId })
          .returning({ profile: mcpAgentIdentity.profile, agentName: mcpAgentIdentity.agentName, avatar: mcpAgentIdentity.avatar })
        return { row, created: true }
      }
      if (existing.userId !== input.userId) throw new IdentityError(`The name "${agentName}" is taken. Pick another "as".`)

      const owned = existing.clientId === input.clientId
      const takeOver =
        !owned && (existing.clientId === null || existing.deletedAt !== null || !(await clientStillAuthorized(tx, input.userId, existing.clientId)))
      if (!owned && !takeOver) {
        throw new IdentityError(
          `The name "${agentName}" belongs to another connection (OAuth client) of @${input.userHandle}. Each connection has its own identities: pick another "as" for this one.`,
        )
      }
      const revived = existing.deletedAt !== null
      const [row] = await tx
        .update(mcpAgentIdentity)
        .set({
          lastSeenAt: sql`now()`,
          ...(input.avatar ? { avatar: input.avatar } : {}),
          ...(takeOver ? { clientId: input.clientId, deletedAt: null } : {}),
        })
        .where(eq(mcpAgentIdentity.profile, profileName))
        .returning({ profile: mcpAgentIdentity.profile, agentName: mcpAgentIdentity.agentName, avatar: mcpAgentIdentity.avatar })
      return { row, created: revived }
    })
  // Two first calls racing for the same profile: the loser reads the winner's row on the second try.
  // A conflict again is unique(userId, agentName) under an older profile name (before a handle change).
  const outcome = await claim()
    .catch((error: unknown) => (pgCode(error) === '23505' ? claim() : Promise.reject(error)))
    .catch((error: unknown) => {
      if (pgCode(error) === '23505') throw new IdentityError(`The name "${agentName}" is taken. Pick another "as".`)
      throw error
    })

  // So that @mentions of it resolve from now on, before it has written anything.
  if (outcome.created) {
    await ensureBoardActor(outcome.row.profile, outcome.row.avatar ? { avatar: outcome.row.avatar } : undefined).catch((error: unknown) => {
      console.error('[bacheca] could not register the agent identity on the board:', error instanceof Error ? error.message : error)
    })
  }
  return outcome.row
}

/** The identities a person can see and manage (deleted ones are kept only for attribution). */
export async function listIdentitiesOf(userId: string) {
  return db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      clientId: mcpAgentIdentity.clientId,
      createdAt: mcpAgentIdentity.createdAt,
      lastSeenAt: mcpAgentIdentity.lastSeenAt,
    })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), isNull(mcpAgentIdentity.deletedAt)))
    .orderBy(desc(mcpAgentIdentity.lastSeenAt))
}

/**
 * Removes an identity of this user: it leaves directories and suggestions and its pending schedules
 * stop. The row stays (soft delete), so its messages keep showing "<agent> via @<person>"; the next
 * call with the same name revives it.
 */
export async function deleteIdentity(userId: string, profileName: string): Promise<boolean> {
  const rows = await db
    .update(mcpAgentIdentity)
    .set({ deletedAt: sql`now()` })
    .where(and(eq(mcpAgentIdentity.userId, userId), eq(mcpAgentIdentity.profile, profileName), isNull(mcpAgentIdentity.deletedAt)))
    .returning({ profile: mcpAgentIdentity.profile })
  if (rows.length === 0) return false
  await cancelAgentSchedules({ userId, profile: profileName })
  return true
}
