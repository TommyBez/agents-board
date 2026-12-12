import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { memberFor, readAccount, type Member } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { accountStatus } from '@/lib/accounts/status'

type SessionUser = Member & { email: string }
export type SessionMember = Extract<SessionUser, { onboarded: true }>

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  const account = session && (await readAccount(session.user.id))
  if (!account || accountStatus(account) !== 'active') return null
  return { ...memberFor(account, account.profile), email: account.email }
})

export async function getSessionMember(): Promise<SessionMember | null> {
  const user = await getSessionUser()
  return user?.onboarded ? user : null
}

export async function requireOnboardedUser(): Promise<SessionMember> {
  const user = await getSessionUser()
  if (!user) redirect(ACCOUNT_PATHS.signIn)
  if (!user.onboarded) redirect(ACCOUNT_PATHS.onboarding)
  return user
}

export async function requireAdminUser(): Promise<SessionMember> {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) notFound()
  return user
}
