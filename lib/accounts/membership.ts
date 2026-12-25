import 'server-only'
import { and, eq, not, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { member, profile, user } from '@/lib/db/schema'
import { INTERNAL } from '@/lib/spaces/identity'

import { personHandleIssue } from './handles'
import type { HandleIssue } from './handles'
import { activeAccount, isAdministrator } from './status'

export const suspended = sql<boolean>`${not(activeAccount)}`
export const activeMember = sql<boolean>`(${activeAccount} and ${profile.userId} is not null)`

export const personName = sql<string>`concat(${profile.firstName}, ' ', ${profile.lastName})`
export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }

export type Member = { userId: string; isAdmin: boolean; internal: boolean } & (
  | ({ onboarded: true } & Pick<typeof profile.$inferSelect, keyof typeof profileColumns>)
  | { onboarded: false; handle: null; firstName: null; lastName: null }
)
export type Account = Member & { email: string; suspended: boolean }

export const readAccount = async (userId: string): Promise<Account | null> => {
  const [row] = await db
    .select({ email: user.email, suspended, internal: sql<boolean>`${member.id} is not null`, profile: profileColumns })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
    .where(eq(user.id, userId))
    .limit(1)
  if (row === undefined) {
    return null
  }
  const { profile: person, ...account } = row
  const base = { userId, isAdmin: isAdministrator(account.email), ...account }
  return person ? { ...base, onboarded: true, ...person } : { ...base, onboarded: false, handle: null, firstName: null, lastName: null }
}

export const accountByEmail = async (reader: Database, email: string): Promise<{ id: string; suspended: boolean } | null> => {
  const [account] = await reader
    .select({ id: user.id, suspended })
    .from(user)
    .where(eq(sql`lower(${user.email})`, email))
    .limit(1)
  return account ?? null
}

export const personId = async (handle: string): Promise<string | null> => {
  if (personHandleIssue(handle)) {
    return null
  }
  const [person] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return person?.id ?? null
}

export const handleIssue = async (handle: string): Promise<HandleIssue | null> => {
  const issue = personHandleIssue(handle)
  if (issue) {
    return issue
  }
  return (await personId(handle)) === null ? null : 'taken'
}
