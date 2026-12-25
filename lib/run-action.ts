import 'server-only'
import { refresh } from 'next/cache'
import { unstable_rethrow } from 'next/navigation'

import type { Account } from './accounts/membership'
import { ACTION_FAILED } from './action-result'
import type { ActionResult } from './action-result'
import { failureWording } from './refusals'
import { getSessionUser } from './session'
import type { SessionMember } from './session'

export interface Gates {
  account: Account
  onboarded: SessionMember
  member: SessionMember
  administrator: SessionMember
}

type Gate = keyof Gates
interface Refused {
  ok: false
  error: string
}

const onboarded = (me: Account): SessionMember | string => (me.onboarded ? me : 'Completa prima il tuo profilo.')

const admitted: { [G in Gate]: (me: Account) => Gates[G] | string } = {
  account: (me) => me,
  onboarded,
  member: (me) => (me.onboarded && !me.internal ? 'Spazio non disponibile.' : onboarded(me)),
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

export const memberAction = async <Result extends ActionResult>(
  operation: (member: SessionMember) => Promise<Result>
): Promise<Result | Refused> =>
  await runAction('member', async (member) => {
    const result = await operation(member)
    if (result.ok) {
      refresh()
    }
    return result
  })
