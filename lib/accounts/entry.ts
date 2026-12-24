import 'server-only'
import { entryPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { openSpaces } from '@/lib/spaces/access'
import type { Space } from '@/lib/spaces/model'
import type { ReturnTarget } from '@/lib/spaces/return'
import { onboardingPath, SPACES } from '@/lib/spaces/routes'

import type { Member } from './membership'
import { ACCOUNT_PATHS, withQuery } from './routes'

interface Arrival {
  authorization?: string | null
  target?: ReturnTarget | null
}

type NextStep =
  | { kind: 'onboarding'; href: string; space: Space | null }
  | { kind: 'authorize'; href: string }
  | { kind: 'enter'; href: string }

export const nextStep = async (me: Member | null, { authorization = null, target }: Arrival = {}): Promise<NextStep> => {
  if (!me) {
    return { kind: 'enter', href: withQuery(ACCOUNT_PATHS.signIn, authorization ?? target?.query) }
  }
  if (authorization !== null) {
    const href = withQuery(ACCOUNT_PATHS.onboarding, authorization)
    return me.onboarded ? { kind: 'authorize', href } : { kind: 'onboarding', href, space: null }
  }
  const spaces = await openSpaces(db, me.userId)
  const requested = target && spaces.find(({ path }) => path === target.space)
  if (me.onboarded) {
    return { kind: 'enter', href: target && requested ? target.href : entryPath(spaces) }
  }
  if (target && requested) {
    return { kind: 'onboarding', href: withQuery(ACCOUNT_PATHS.onboarding, target.query), space: requested }
  }
  if (spaces.length === 0) {
    return { kind: 'enter', href: SPACES }
  }
  const [space] = spaces
  return { kind: 'onboarding', href: onboardingPath(space.path), space }
}
