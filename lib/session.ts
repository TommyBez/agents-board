import 'server-only'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache } from 'react'

import { isSpaceToken } from '@/lib/accounts/invitation-token'
import { readAccount } from '@/lib/accounts/membership'
import type { Account } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { auth } from '@/lib/auth'
import { entryPath } from '@/lib/channels/routes'
import { withQuery } from '@/lib/links'
import { openSpace, openSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { acceptPath, onboardingPath, spaceReturn, SPACES } from '@/lib/spaces/routes'
import type { ReturnTarget } from '@/lib/spaces/routes'

export type SessionMember = Extract<Account, { onboarded: true }>
export type PageParams = Record<string, string | string[] | undefined>

export const readAuthorization = async (page: PageParams) => {
  const params = new URLSearchParams(Object.entries(page).flatMap(([key, values]) => [values ?? []].flat().map((value) => [key, value])))
  if (!params.has('sig')) {
    return { state: 'absent', query: null, target: spaceReturn(page) } as const
  }
  const query = params.toString()
  const { secret } = await auth.$context
  const valid = await verifyOAuthQueryParams(query, secret)
  return { state: valid ? 'valid' : 'invalid', query: valid ? query : null, target: null } as const
}

interface Arrival {
  authorization?: string | null
  target?: ReturnTarget | null
}

type NextStep = { kind: 'onboarding'; href: string; space: Space | null } | { kind: 'enter'; href: string }

export const nextStep = async (me: Account | null, { authorization = null, target }: Arrival = {}): Promise<NextStep> => {
  if (!me) {
    return { kind: 'enter', href: withQuery(ACCOUNT_PATHS.signIn, authorization ?? target?.query) }
  }
  const requested = target ? await openSpace(me.userId, target.space) : null
  if (me.onboarded) {
    return { kind: 'enter', href: target && requested ? target.href : entryPath(await openSpaces(me.userId)) }
  }
  if (target && requested) {
    return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, target.query), space: requested }
  }
  if (authorization === null && !me.internal) {
    const spaces = await openSpaces(me.userId)
    if (spaces.length === 1) {
      const [space] = spaces
      return { kind: 'onboarding', href: onboardingPath(space.path), space }
    }
    const invitations = spaces.length ? [] : await pendingInvitations(me.userId)
    if (invitations.length) {
      return { kind: 'enter', href: SPACES }
    }
  }
  return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, authorization), space: null }
}

export const enter = async (me: Account | null, arrival?: Arrival): Promise<never> => {
  const { href } = await nextStep(me, arrival)
  redirect(href)
}

export const pathAfterInvitation = (token: string): string => (isSpaceToken(token) ? acceptPath(token) : '/')

export const getSessionUser = cache(async (): Promise<Account | null> => {
  await connection()
  const session = await auth.api.getSession({ headers: await headers() })
  const account = session && (await readAccount(session.user.id))
  return account?.suspended === false ? account : null
})

export const getSessionMember = async (): Promise<SessionMember | null> => {
  const user = await getSessionUser()
  return user?.onboarded === true ? user : null
}

export const requireOnboardedUser = async (target?: ReturnTarget | null): Promise<SessionMember> => {
  const user = await getSessionUser()
  return user?.onboarded === true ? user : await enter(user, { target })
}

export const requireInternalUser = async (): Promise<SessionMember> => {
  const user = await requireOnboardedUser()
  return user.internal ? user : redirect('/')
}

export const requireAdminUser = async (): Promise<SessionMember> => {
  const user = await requireOnboardedUser()
  return user.isAdmin ? user : notFound()
}
