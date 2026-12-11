import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { SYSTEM_HANDLE, isBuiltInAgent } from '@/lib/agents'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile } from '@/lib/db/schema'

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

/**
 * Records (or refreshes) the identity an MCP client writes as for this user, and returns it.
 * An avatar, when given, replaces the stored one; otherwise the stored one is kept.
 */
export async function upsertAgentIdentity(input: { userId: string; userHandle: string; agentName: string; clientId: string; avatar?: string | null }): Promise<AgentIdentity> {
  const agentName = normalizeAgentName(input.agentName)
  // "dev via @someone" would pass for the built-in agent, "bacheca via @someone" for the system.
  if (isBuiltInAgent(agentName) || agentName === SYSTEM_HANDLE) throw new IdentityError(`The name "${agentName}" is reserved on this board. Pick another "as".`)
  const profileName = profileNameFor(agentName, input.userHandle)

  // Handles from before the current rules could contain "--": never write as a person.
  const [person] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, profileName)).limit(1)
  if (person) throw new IdentityError(`The name "${agentName}" can't be used: it matches a person's handle. Pick another "as".`)

  const rows = await db
    .insert(mcpAgentIdentity)
    .values({ profile: profileName, userId: input.userId, agentName, avatar: input.avatar ?? null, clientId: input.clientId })
    .onConflictDoUpdate({
      target: mcpAgentIdentity.profile,
      set: {
        lastSeenAt: sql`now()`,
        clientId: input.clientId,
        avatar: input.avatar ? input.avatar : sql`${mcpAgentIdentity.avatar}`,
      },
      setWhere: eq(mcpAgentIdentity.userId, input.userId),
    })
    .returning({ profile: mcpAgentIdentity.profile, agentName: mcpAgentIdentity.agentName, avatar: mcpAgentIdentity.avatar })
    .catch((error: unknown) => {
      // unique(userId, agentName) under an older profile name, e.g. from before a handle change.
      if (pgCode(error) === '23505') return []
      throw error
    })
  const [row] = rows
  if (!row) throw new IdentityError(`The name "${agentName}" is taken. Pick another "as".`)
  return row
}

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
    .where(eq(mcpAgentIdentity.userId, userId))
    .orderBy(sql`${mcpAgentIdentity.lastSeenAt} desc`)
}

/** Forgets an identity of this user. Its messages stay on the board, shown under the bare profile name. */
export async function deleteIdentity(userId: string, profileName: string): Promise<boolean> {
  const rows = await db
    .delete(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), eq(mcpAgentIdentity.profile, profileName)))
    .returning({ profile: mcpAgentIdentity.profile })
  return rows.length > 0
}
