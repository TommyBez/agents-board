import 'server-only'
import { eq } from 'drizzle-orm'

import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invite, inviteRequest, profile, user } from '@/lib/db/schema'
import { demand } from '@/lib/user-error'

import { HANDLE_TAKEN } from './membership'
import { fullName } from './profile'
import type { PersonName, ProfileFields } from './profile'

export const suggestedName = async (userId: string): Promise<string> => {
  const [request] = await db
    .select({ name: inviteRequest.name })
    .from(invite)
    .innerJoin(inviteRequest, eq(invite.requestId, inviteRequest.id))
    .where(eq(invite.usedByUserId, userId))
    .limit(1)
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
    .set({ name: fullName(name.firstName, name.lastName), updatedAt: new Date() })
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
