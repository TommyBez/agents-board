import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { memberFor, readProfile } from '@/lib/accounts/membership'

export type SessionUser = ReturnType<typeof memberFor> & { email: string }
export type SessionMember = SessionUser & { handle: string }

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user || !session.user.emailVerified || session.user.banned) return null
  return { ...memberFor(session.user, await readProfile(session.user.id)), email: session.user.email }
})

export function isMember(user: SessionUser | null): user is SessionMember {
  return Boolean(user?.onboarded && user.handle)
}

export async function getSessionMember(): Promise<SessionMember | null> {
  const user = await getSessionUser()
  return isMember(user) ? user : null
}

export async function requireOnboardedUser(): Promise<SessionMember> {
  const user = await getSessionUser()
  if (!user) redirect('/sign-in')
  if (!isMember(user)) redirect('/onboarding')
  return user
}

export async function requireAdminUser(): Promise<SessionMember> {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) redirect('/')
  return user
}
