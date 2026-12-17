import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { member, profile, user } from '@/lib/db/schema'
import { INTERNAL } from '@/lib/spaces/identity'
import { personHandleIssue } from './handles'
import { activeAccountSql, isAdministrator } from './status'

export const activeAccount = sql<boolean>`${sql.raw(activeAccountSql('"user"'))}`
export const suspended = sql<boolean>`not (${activeAccount})`
export const activeMember = sql<boolean>`(${activeAccount} and ${profile.userId} is not null)`

export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }

type MemberProfile = { handle: string; firstName: string; lastName: string }

export type Member = { userId: string; isAdmin: boolean; internal: boolean } & (
  | ({ onboarded: true } & MemberProfile)
  | { onboarded: false; handle: null; firstName: null; lastName: null }
)
export interface Account {
  email: string
  suspended: boolean
  member: Member
}

export async function readAccount(userId: string): Promise<Account | null> {
  const [row] = await db
    .select({ email: user.email, suspended, internal: sql<boolean>`${member.id} is not null`, profile: profileColumns })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
    .where(eq(user.id, userId))
    .limit(1)
  if (!row) return null
  const { email, suspended: isSuspended, internal, profile: person } = row
  const base = { userId, isAdmin: isAdministrator(email), internal }
  return {
    email,
    suspended: isSuspended,
    member: person ? { ...base, onboarded: true, ...person } : { ...base, onboarded: false, handle: null, firstName: null, lastName: null },
  }
}

export async function accountByEmail(reader: Pick<typeof db, 'select'>, email: string) {
  const [account] = await reader.select({ id: user.id, suspended }).from(user).where(eq(sql`lower(${user.email})`, email)).limit(1)
  return account ?? null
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
  return (await personId(handle)) ? 'taken' : null
}
