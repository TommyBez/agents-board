import 'server-only'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache } from 'react'

import { nextStep } from '@/lib/accounts/entry'
import { readAccount } from '@/lib/accounts/membership'
import type { Member } from '@/lib/accounts/membership'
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

export const getSessionMember = async (): Promise<SessionMember | null> => {
  const user = await getSessionUser()
  return user?.onboarded === true ? user : null
}

export const requireOnboardedUser = async (target?: ReturnTarget | null): Promise<SessionMember> => {
  const user = await getSessionUser()
  if (user?.onboarded !== true) {
    const { href } = await nextStep(user, { target })
    redirect(href)
  }
  return user
}

export const requireInternalUser = async (): Promise<SessionMember> => {
  const user = await requireOnboardedUser()
  if (!user.internal) {
    redirect('/')
  }
  return user
}

export const requireAdminUser = async (): Promise<SessionMember> => {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) {
    notFound()
  }
  return user
}
