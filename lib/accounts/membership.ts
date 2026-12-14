import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile, user } from '@/lib/db/schema'
import { personHandleIssue } from './handles'
import { SUSPENDED_SQL, isAdministrator } from './status'

export const suspended = sql<boolean>`${sql.raw(SUSPENDED_SQL)}`
export const activeAccount = sql<boolean>`not (${suspended})`
export const activeMember = sql<boolean>`(${activeAccount} and ${profile.userId} is not null)`

export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }

type MemberProfile = { handle: string; firstName: string; lastName: string }

export type Member = { userId: string; isAdmin: boolean } & (
  | ({ onboarded: true } & MemberProfile)
  | { onboarded: false; handle: null; firstName: null; lastName: null }
)

export function memberFor(account: { id: string; email: string; emailVerified: boolean }, row: MemberProfile | null | undefined): Member {
  const base = { userId: account.id, isAdmin: isAdministrator(account) }
  return row ? { ...base, onboarded: true, ...row } : { ...base, onboarded: false, handle: null, firstName: null, lastName: null }
}

export async function readAccount(userId: string) {
  const [row] = await db
    .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, suspended, profile: profileColumns })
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

export async function handleIssue(handle: string): Promise<HandleIssue | null> {
  const issue = personHandleIssue(handle)
  if (issue) return issue
  const [agent] = await db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(eq(mcpAgentIdentity.profile, handle)).limit(1)
  if (agent) return 'reserved'
  return (await personId(handle)) ? 'taken' : null
}
