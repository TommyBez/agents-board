import 'server-only'
import { entryPath } from '@/lib/channels/routes'
import { pool } from '@/lib/db'
import { openSpace, openSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { acceptPath, onboardingPath, spacePath, SPACES, type ReturnTarget } from '@/lib/spaces/routes'
import { invitationKind } from './invitation-token'
import type { Member } from './membership'
import { ACCOUNT_PATHS, withQuery } from './routes'

interface Arrival {
  authorization?: string | null
  target?: ReturnTarget | null
}

type NextStep =
  | { kind: 'onboarding'; href: string; space: Space | null; next: string }
  | { kind: 'authorize'; href: string }
  | { kind: 'enter'; href: string }

function onboardingStep(query?: string | null): NextStep {
  return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, query), space: null, next: '/' }
}

export async function nextStep(me: Member | null, { authorization, target }: Arrival = {}): Promise<NextStep> {
  if (!me) return { kind: 'enter', href: withQuery(ACCOUNT_PATHS.signIn, authorization ?? target?.query) }
  if (authorization) {
    return me.onboarded ? { kind: 'authorize', href: withQuery(ACCOUNT_PATHS.onboarding, authorization) } : onboardingStep(authorization)
  }
  const requested = target ? await openSpace(pool, me.userId, target.space) : null
  if (me.onboarded) {
    return { kind: 'enter', href: target && requested ? target.href : entryPath(await openSpaces(pool, me.userId)) }
  }
  if (target && requested) return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, target.query), space: requested, next: target.href }
  if (me.internal) return onboardingStep()
  const spaces = await openSpaces(pool, me.userId)
  if (spaces.length === 1) {
    const [space] = spaces
    return { kind: 'onboarding', href: onboardingPath(space.path), space, next: spacePath(space.path) }
  }
  if (!spaces.length && (await pendingInvitations(me.userId)).length) return { kind: 'enter', href: SPACES }
  return onboardingStep()
}

export function pathAfterInvitation(token: string): string {
  return invitationKind(token) === 'space' ? acceptPath(token) : '/'
}
