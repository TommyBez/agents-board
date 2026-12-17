import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { nextStep } from '@/lib/accounts/entry'
import { readAccount, type Member } from '@/lib/accounts/membership'
import { auth } from '@/lib/auth'
import type { ReturnTarget } from '@/lib/spaces/routes'

export type SessionUser = Member & { email: string }
export type SessionMember = Extract<SessionUser, { onboarded: true }>

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  await connection()
  const session = await auth.api.getSession({ headers: await headers() })
  const account = session && (await readAccount(session.user.id))
  return account && !account.suspended ? { ...account.member, email: account.email } : null
})

export async function getSessionMember(): Promise<SessionMember | null> {
  const user = await getSessionUser()
  return user?.onboarded ? user : null
}

export async function requireOnboardedUser(target?: ReturnTarget | null): Promise<SessionMember> {
  const user = await getSessionUser()
  if (!user?.onboarded) redirect((await nextStep(user, { target })).href)
  return user
}

export async function requireInternalUser(): Promise<SessionMember> {
  const user = await requireOnboardedUser()
  if (!user.internal) redirect('/')
  return user
}

export async function requireAdminUser(): Promise<SessionMember> {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) notFound()
  return user
}
