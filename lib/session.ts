import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { auth } from '@/lib/auth'
import { memberFor, readAccount, type Member } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS, withQuery } from '@/lib/accounts/routes'

import { inStudio } from './spaces/access'
import { pool } from './db'

type SessionUser = Member & { email: string; internal: boolean }
export type SessionMember = Extract<SessionUser, { onboarded: true }>

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  await connection()
  const session = await auth.api.getSession({ headers: await headers() })
  const account = session && (await readAccount(session.user.id))
  if (!account || account.suspended) return null
  const internal = await inStudio(pool, account.id)
  const member = memberFor(account, account.profile)
  return { ...member, isAdmin: internal && member.isAdmin, internal, email: account.email }
})

export async function getSessionMember(): Promise<SessionMember | null> {
  const user = await getSessionUser()
  return user?.onboarded ? user : null
}

export async function requireOnboardedUser(query?: string): Promise<SessionMember> {
  const user = await getSessionUser()
  if (!user) redirect(withQuery(ACCOUNT_PATHS.signIn, query))
  if (!user.onboarded) redirect(withQuery(ACCOUNT_PATHS.onboarding, query))
  return user
}

export async function requireAdminUser(): Promise<SessionMember> {
  const user = await requireOnboardedUser()
  if (!user.isAdmin) notFound()
  return user
}
