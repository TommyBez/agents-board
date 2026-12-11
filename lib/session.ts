import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import { isCompleteProfile, isValidPersonHandle } from '@/lib/board-actors'

export type UserRole = 'admin' | 'user'

export interface SessionUser {
  userId: string
  email: string
  /** The Board identity; null until the person has one that is valid under the current rules. */
  handle: string | null
  /** A handle from before the current rules (e.g. `maria_rossi`, `dev`): onboarding asks for a new one. */
  legacyHandle: string | null
  role: UserRole
  isAdmin: boolean
  firstName: string | null
  lastName: string | null
  onboarded: boolean
}

// Every gate goes through here: an unverified or banned account counts as signed out,
// including sessions created before email verification was required.
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user || !session.user.emailVerified || session.user.banned) return null
  const [row] = await db
    .select({ handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName })
    .from(profile)
    .where(eq(profile.userId, session.user.id))
    .limit(1)
  const role: UserRole = session.user.role === 'admin' ? 'admin' : 'user'
  // A handle that is no longer valid (invalid Board name, unmentionable, reserved such as `dev`) is
  // never written as: the person counts as having no handle until they pick a new one.
  const stored = row?.handle ?? null
  const handle = stored && isValidPersonHandle(stored) ? stored : null
  const firstName = row?.firstName?.trim() || null
  const lastName = row?.lastName?.trim() || null
  return {
    userId: session.user.id,
    email: session.user.email,
    handle,
    legacyHandle: stored && !handle ? stored : null,
    role,
    isAdmin: role === 'admin',
    firstName,
    lastName,
    onboarded: isCompleteProfile({ handle, firstName, lastName }),
  }
})

/** For pages that need a signed-in user, onboarded or not (e.g. the onboarding page itself). */
export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) redirect('/sign-in')
  return user
}

/** For every page of the board: signed in, verified and through onboarding. */
export async function requireOnboardedUser(): Promise<SessionUser & { handle: string }> {
  const user = await requireSessionUser()
  if (!user.onboarded || !user.handle) redirect('/onboarding')
  return { ...user, handle: user.handle }
}

/** For admin-only pages: anyone else gets a 404-like redirect to the board. */
export async function requireAdminUser(): Promise<SessionUser & { handle: string }> {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) redirect('/')
  return user
}
