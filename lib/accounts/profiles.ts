import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { invite, inviteRequest, profile, user } from '@/lib/db/schema'
import { fullName, splitFullName, type ProfileFields } from './profile'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export async function profileDefaults(member: { userId: string; firstName: string | null; lastName: string | null }) {
  const [row] = await db
    .select({ name: user.name, bio: profile.bio, links: profile.links })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, member.userId))
    .limit(1)
  const [request] =
    row && !row.name && !member.firstName
      ? await db
          .select({ name: inviteRequest.name })
          .from(invite)
          .innerJoin(inviteRequest, eq(invite.requestId, inviteRequest.id))
          .where(eq(invite.usedByUserId, member.userId))
          .limit(1)
      : []
  const signUp = splitFullName(row?.name || request?.name || '')
  return { firstName: member.firstName ?? signUp.firstName, lastName: member.lastName ?? signUp.lastName, bio: row?.bio ?? '', links: row?.links ?? [] }
}

export type ProfileDefaults = Awaited<ReturnType<typeof profileDefaults>>

async function syncName(tx: Tx, userId: string, fields: ProfileFields, now: Date) {
  await tx.update(user).set({ name: fullName(fields.firstName, fields.lastName), updatedAt: now }).where(eq(user.id, userId))
}

export async function onboard(userId: string, handle: string, fields: ProfileFields): Promise<boolean> {
  return db.transaction(async (tx) => {
    const now = new Date()
    const inserted = await tx.insert(profile).values({ userId, handle, ...fields }).onConflictDoNothing().returning({ userId: profile.userId })
    const saved = inserted.length ? inserted : await tx.update(profile).set(fields).where(eq(profile.userId, userId)).returning({ userId: profile.userId })
    if (!saved.length) return false
    await syncName(tx, userId, fields, now)
    return true
  })
}

export async function updateProfile(userId: string, fields: ProfileFields): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(profile).set(fields).where(eq(profile.userId, userId))
    await syncName(tx, userId, fields, new Date())
  })
}
