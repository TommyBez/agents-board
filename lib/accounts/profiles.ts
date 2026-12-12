import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'
import { fullName, splitFullName, type ProfileFields } from './profile'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export async function profileDefaults(member: { userId: string; firstName: string | null; lastName: string | null }) {
  const [row] = await db
    .select({ name: user.name, bio: profile.bio, links: profile.links })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, member.userId))
    .limit(1)
  // Before onboarding, Better Auth has just the full name entered at sign-up.
  const signUp = splitFullName(row?.name ?? '')
  return { firstName: member.firstName ?? signUp.firstName, lastName: member.lastName ?? signUp.lastName, bio: row?.bio ?? '', links: row?.links ?? [] }
}

export type ProfileDefaults = Awaited<ReturnType<typeof profileDefaults>>

async function syncName(tx: Tx, userId: string, fields: ProfileFields, now: Date) {
  await tx.update(user).set({ name: fullName(fields.firstName, fields.lastName), updatedAt: now }).where(eq(user.id, userId))
}

// False when another account holds the handle.
export async function onboard(userId: string, handle: string, fields: ProfileFields): Promise<boolean> {
  return db.transaction(async (tx) => {
    const now = new Date()
    // Another tab can win the insert. Only update our own row, without ever replacing its Board identity.
    const inserted = await tx.insert(profile).values({ userId, handle, ...fields, onboardedAt: now }).onConflictDoNothing().returning({ userId: profile.userId })
    const saved = inserted.length
      ? inserted
      : await tx
          .update(profile)
          .set({ ...fields, onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` })
          .where(eq(profile.userId, userId))
          .returning({ userId: profile.userId })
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
