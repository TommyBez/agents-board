import 'server-only'
import { entryPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { withQuery } from '@/lib/links'
import { openSpace, openSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { acceptPath, onboardingPath, spacePath, SPACES } from '@/lib/spaces/routes'
import type { ReturnTarget } from '@/lib/spaces/routes'

import { invitationKind } from './invitation-token'
import type { Member } from './membership'
import { ACCOUNT_PATHS } from './routes'

interface Arrival {
  authorization?: string | null
  target?: ReturnTarget | null
}

type NextStep =
  | { kind: 'onboarding'; href: string; space: Space | null; next: string }
  | { kind: 'authorize'; href: string }
  | { kind: 'enter'; href: string }

const onboardingStep = (query?: string | null): NextStep => ({
  kind: 'onboarding',
  href: withQuery(ACCOUNT_PATHS.onboarding, query),
  space: null,
  next: '/',
})

export const nextStep = async (me: Member | null, { authorization = null, target }: Arrival = {}): Promise<NextStep> => {
  if (!me) {
    return { kind: 'enter', href: withQuery(ACCOUNT_PATHS.signIn, authorization ?? target?.query) }
  }
  if (authorization !== null) {
    return me.onboarded ? { kind: 'authorize', href: withQuery(ACCOUNT_PATHS.onboarding, authorization) } : onboardingStep(authorization)
  }
  const requested = target ? await openSpace(db, me.userId, target.space) : null
  if (me.onboarded) {
    return { kind: 'enter', href: target && requested ? target.href : entryPath(await openSpaces(db, me.userId)) }
  }
  if (target && requested) {
    return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, target.query), space: requested, next: target.href }
  }
  if (me.internal) {
    return onboardingStep()
  }
  const spaces = await openSpaces(db, me.userId)
  if (spaces.length === 1) {
    const [space] = spaces
    return { kind: 'onboarding', href: onboardingPath(space.path), space, next: spacePath(space.path) }
  }
  if (!spaces.length) {
    const invitations = await pendingInvitations(me.userId)
    if (invitations.length) {
      return { kind: 'enter', href: SPACES }
    }
  }
  return onboardingStep()
}

export const pathAfterInvitation = (token: string): string => (invitationKind(token) === 'space' ? acceptPath(token) : '/')
