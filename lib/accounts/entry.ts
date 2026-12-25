import 'server-only'
import { redirect } from 'next/navigation'

import { entryPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { withQuery } from '@/lib/links'
import { openSpace, openSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { acceptPath, onboardingPath, SPACES } from '@/lib/spaces/routes'
import type { ReturnTarget } from '@/lib/spaces/routes'

import { isSpaceToken } from './invitation-token'
import type { Member } from './membership'
import { ACCOUNT_PATHS } from './routes'

interface Arrival {
  authorization?: string | null
  target?: ReturnTarget | null
}

type NextStep = { kind: 'onboarding'; href: string; space: Space | null } | { kind: 'enter'; href: string }

export const nextStep = async (me: Member | null, { authorization = null, target }: Arrival = {}): Promise<NextStep> => {
  if (!me) {
    return { kind: 'enter', href: withQuery(ACCOUNT_PATHS.signIn, authorization ?? target?.query) }
  }
  const requested = target ? await openSpace(db, me.userId, target.space) : null
  if (me.onboarded) {
    return { kind: 'enter', href: target && requested ? target.href : entryPath(await openSpaces(db, me.userId)) }
  }
  if (target && requested) {
    return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, target.query), space: requested }
  }
  if (authorization === null && !me.internal) {
    const spaces = await openSpaces(db, me.userId)
    if (spaces.length === 1) {
      const [space] = spaces
      return { kind: 'onboarding', href: onboardingPath(space.path), space }
    }
    if (!spaces.length) {
      const invitations = await pendingInvitations(me.userId)
      if (invitations.length) {
        return { kind: 'enter', href: SPACES }
      }
    }
  }
  return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, authorization), space: null }
}

export const enter = async (me: Member | null, arrival?: Arrival): Promise<never> => {
  const { href } = await nextStep(me, arrival)
  redirect(href)
}

export const pathAfterInvitation = (token: string): string => (isSpaceToken(token) ? acceptPath(token) : '/')
