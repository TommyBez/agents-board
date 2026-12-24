import 'server-only'
import { eq } from 'drizzle-orm'

import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invitation, inviteRequest, profile, user } from '@/lib/db/schema'

import { fullName } from './profile'
import type { PersonName, ProfileFields } from './profile'

export const suggestedName = async (userId: string): Promise<string> => {
  const [request] = await db
    .select({ name: inviteRequest.name })
    .from(invitation)
    .innerJoin(inviteRequest, eq(inviteRequest.id, invitation.requestId))
    .where(eq(invitation.acceptedBy, userId))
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

export const onboard = async (userId: string, handle: string, name: PersonName): Promise<boolean> =>
  await db.transaction(async (tx) => {
    const created = await tx
      .insert(profile)
      .values({ userId, handle, ...name })
      .onConflictDoNothing()
      .returning({ userId: profile.userId })
    if (!created.length) {
      return false
    }
    await syncName(tx, userId, name)
    return true
  })

export const updateProfile = async (userId: string, fields: ProfileFields): Promise<void> => {
  await db.transaction(async (tx) => {
    await tx.update(profile).set(fields).where(eq(profile.userId, userId))
    await syncName(tx, userId, fields)
  })
}
