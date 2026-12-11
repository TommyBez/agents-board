import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'
import type { SessionUser } from '@/lib/session'

export async function profileDefaults(me: SessionUser) {
  const [row] = await db
    .select({ name: user.name, bio: profile.bio, links: profile.links })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, me.userId))
    .limit(1)
  // Before onboarding, Better Auth has just the full name entered at sign-up.
  const [first = '', ...rest] = (row?.name ?? '').trim().split(/\s+/)
  return { firstName: me.firstName ?? first, lastName: me.lastName ?? rest.join(' '), bio: row?.bio ?? '', links: row?.links ?? [] }
}
