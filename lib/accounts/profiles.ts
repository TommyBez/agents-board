import 'server-only'
import { eq } from 'drizzle-orm'
import { db, type Tx } from '@/lib/db'
import { invite, inviteRequest, profile, user } from '@/lib/db/schema'
import { fullName, type PersonName, type ProfileFields } from './profile'

export async function suggestedName(userId: string): Promise<string> {
  const [request] = await db
    .select({ name: inviteRequest.name })
    .from(invite)
    .innerJoin(inviteRequest, eq(invite.requestId, inviteRequest.id))
    .where(eq(invite.usedByUserId, userId))
    .limit(1)
  return request?.name ?? ''
}

export async function readProfile(userId: string): Promise<ProfileFields> {
  const [fields] = await db
    .select({ firstName: profile.firstName, lastName: profile.lastName, bio: profile.bio, links: profile.links })
    .from(profile)
    .where(eq(profile.userId, userId))
  return fields
}

async function syncName(tx: Tx, userId: string, name: PersonName) {
  await tx.update(user).set({ name: fullName(name.firstName, name.lastName), updatedAt: new Date() }).where(eq(user.id, userId))
}

export async function onboard(userId: string, handle: string, name: PersonName): Promise<boolean> {
  return db.transaction(async (tx) => {
    const created = await tx.insert(profile).values({ userId, handle, ...name }).onConflictDoNothing().returning({ userId: profile.userId })
    if (!created.length) return false
    await syncName(tx, userId, name)
    return true
  })
}

export async function updateProfile(userId: string, fields: ProfileFields): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(profile).set(fields).where(eq(profile.userId, userId))
    await syncName(tx, userId, fields)
  })
}
