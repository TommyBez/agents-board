import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile, user } from '@/lib/db/schema'
import { personHandleIssue } from './handles'
import { ACTIVE_ACCOUNT_SQL, ACTIVE_MEMBER_SQL, isAdministrator, SUSPENDED_SQL } from './status'

export const suspended = sql<boolean>`${sql.raw(SUSPENDED_SQL)}`
export const activeAccount = sql<boolean>`${sql.raw(ACTIVE_ACCOUNT_SQL)}`
// Requires a join on profile.
export const activeMember = sql<boolean>`${sql.raw(ACTIVE_MEMBER_SQL)}`

export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }
const memberColumns = { ...profileColumns, onboardedAt: profile.onboardedAt }

type MemberProfile = { handle: string | null; firstName: string | null; lastName: string | null; onboardedAt: Date | null } | null | undefined

type MemberBase = { userId: string; isAdmin: boolean; firstName: string | null; lastName: string | null }
// MCP exposes this view to tools. Account email stays in the web session.
export type Member = MemberBase & ({ onboarded: true; handle: string } | { onboarded: false; handle: string | null })

export function memberFor(account: { id: string; email: string; emailVerified: boolean }, row: MemberProfile): Member {
  const base = {
    userId: account.id,
    isAdmin: isAdministrator(account),
    firstName: row?.firstName?.trim() || null,
    lastName: row?.lastName?.trim() || null,
  }
  return row?.handle && row.onboardedAt ? { ...base, onboarded: true, handle: row.handle } : { ...base, onboarded: false, handle: row?.handle ?? null }
}

// Never cache: a long-running request can outlive a suspension.
export async function readAccount(userId: string) {
  const [row] = await db
    .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, suspended, profile: memberColumns })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1)
  return row
}

export async function personId(handle: string): Promise<string | null> {
  if (personHandleIssue(handle)) return null
  const [person] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return person?.id ?? null
}

type HandleIssue = 'invalid' | 'reserved' | 'taken'

// External agent identities share the Board namespace with people.
export async function handleIssue(handle: string): Promise<HandleIssue | null> {
  const issue = personHandleIssue(handle)
  if (issue) return issue
  const [agent] = await db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(eq(mcpAgentIdentity.profile, handle)).limit(1)
  if (agent) return 'reserved'
  return (await personId(handle)) ? 'taken' : null
}
