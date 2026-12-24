import 'server-only'
import { unstable_rethrow } from 'next/navigation'

import { failureWording } from './action-errors'
import { ACTION_FAILED } from './action-result'
import type { ActionResult } from './action-result'
import { getSessionUser } from './session'
import type { SessionMember, SessionUser } from './session'
import { openSession } from './spaces/session'
import type { SpaceSession } from './spaces/session'

export interface Gates {
  account: SessionUser
  onboarded: SessionMember
  administrator: SessionMember
}

type Gate = keyof Gates
interface Refused {
  ok: false
  error: string
}

const onboarded = (me: SessionUser): SessionMember | string => (me.onboarded ? me : 'Completa prima il tuo profilo.')

const admitted: { [G in Gate]: (me: SessionUser) => Gates[G] | string } = {
  account: (me) => me,
  onboarded,
  administrator: (me) => (me.isAdmin ? onboarded(me) : 'Operazione riservata all’amministratore.'),
}

export const attemptAction = async <Result extends ActionResult>(
  operation: () => Promise<Result>,
  failure = ACTION_FAILED
): Promise<Result | Refused> => {
  try {
    return await operation()
  } catch (error) {
    unstable_rethrow(error)
    const wording = failureWording(error)
    if (wording === null) {
      console.error('[t-board] action failed:', error instanceof Error ? (error.cause ?? error) : error)
    }
    return { ok: false, error: wording ?? failure }
  }
}

export const runAction = async <Allowed extends Gate, Result extends ActionResult>(
  gate: Allowed,
  operation: (me: Gates[Allowed]) => Promise<Result>,
  failure?: string
): Promise<Result | Refused> =>
  await attemptAction<Result | Refused>(async () => {
    const me = await getSessionUser()
    const outcome = me ? admitted[gate](me) : 'La sessione è scaduta. Accedi di nuovo.'
    return typeof outcome === 'string' ? { ok: false, error: outcome } : await operation(outcome)
  }, failure)

export const runInSpace = async <Result extends ActionResult>(
  space: string,
  operation: (session: SpaceSession) => Promise<Result>,
  failure?: string
): Promise<Result | Refused> =>
  await runAction<'onboarded', Result | Refused>(
    'onboarded',
    async (me) => {
      const session = await openSession(me, space)
      return session ? await operation(session) : { ok: false, error: 'Spazio non disponibile.' }
    },
    failure
  )
