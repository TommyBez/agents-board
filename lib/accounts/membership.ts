import 'server-only'
import { and, eq, not, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { invite, inviteRequest, member, profile, user } from '@/lib/db/schema'
import { INTERNAL } from '@/lib/spaces/model'
import { demand } from '@/lib/user-error'

import { personHandleIssue } from './handles'
import { fullName } from './profile'
import type { PersonName, ProfileFields } from './profile'
import { activeAccount, isAdministrator } from './status'

export const suspended = sql<boolean>`${not(activeAccount)}`

export const personName = sql<string>`concat(${profile.firstName}, ' ', ${profile.lastName})`
export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }

export type Account = { userId: string; email: string; isAdmin: boolean; suspended: boolean; internal: boolean } & (
  | ({ onboarded: true } & Pick<typeof profile.$inferSelect, keyof typeof profileColumns>)
  | { onboarded: false; handle: null; firstName: null; lastName: null }
)

export const readAccount = async (userId: string): Promise<Account | null> => {
  const [row] = await db
    .select({ email: user.email, suspended, internal: sql<boolean>`${member.id} is not null`, profile: profileColumns })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
    .where(eq(user.id, userId))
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
  return account ?? null
}

export const personId = async (handle: string): Promise<string | null> => {
  const [person] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return person?.id ?? null
}

const HANDLE_TAKEN = 'Questo identificativo è già in uso. Scegline un altro.'

export const handleIssue = async (handle: string): Promise<string | null> =>
  personHandleIssue(handle) ?? ((await personId(handle)) === null ? null : HANDLE_TAKEN)

export const suggestedName = async (userId: string): Promise<string> => {
  const [request] = await db
    .select({ name: inviteRequest.name })
    .from(invite)
    .innerJoin(inviteRequest, eq(invite.requestId, inviteRequest.id))
    .where(eq(invite.usedByUserId, userId))
  return request?.name ?? ''
}

export const readProfile = async (userId: string): Promise<ProfileFields> => {
  const [fields] = await db
    .select({ firstName: profile.firstName, lastName: profile.lastName, bio: profile.bio, links: profile.links })
    .from(profile)
    .where(eq(profile.userId, userId))
  return fields
}

const syncName = async (tx: Tx, userId: string, name: PersonName) => {
  await tx
    .update(user)
    .set({ name: fullName(name), updatedAt: new Date() })
    .where(eq(user.id, userId))
}

export const onboard = async (userId: string, handle: string, name: PersonName): Promise<void> => {
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .insert(profile)
      .values({ userId, handle, ...name })
      .onConflictDoNothing()
    demand(rowCount === 1, HANDLE_TAKEN)
    await syncName(tx, userId, name)
  })
}

export const updateProfile = async (userId: string, fields: ProfileFields): Promise<void> => {
  await db.transaction(async (tx) => {
    await tx.update(profile).set(fields).where(eq(profile.userId, userId))
    await syncName(tx, userId, fields)
  })
}
