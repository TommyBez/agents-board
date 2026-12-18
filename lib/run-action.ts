import 'server-only'
import { unstable_rethrow } from 'next/navigation'
import { failureWording } from './action-errors'
import { ACTION_FAILED, type ActionResult } from './action-result'
import { getSessionUser, type SessionMember, type SessionUser } from './session'

export interface Gates {
  account: SessionUser
  onboarded: SessionMember
  member: SessionMember
  administrator: SessionMember
}

type Gate = keyof Gates
type Refused = { ok: false; error: string }

function refusal(gate: Gate, me: SessionUser): string | null {
  if (gate === 'account') return null
  if (gate === 'administrator' && !me.isAdmin) return 'Operazione riservata all’amministratore.'
  if (!me.onboarded) return 'Completa prima il tuo profilo.'
  return gate === 'member' && !me.internal ? 'Spazio non disponibile.' : null
}

export async function attemptAction<Result extends ActionResult>(
  operation: () => Promise<Result>,
  failure = ACTION_FAILED,
): Promise<Result | Refused> {
  try {
    return await operation()
  } catch (error) {
    unstable_rethrow(error)
    const wording = failureWording(error)
    if (!wording) console.error('[t-board] action failed:', error instanceof Error ? (error.cause ?? error) : error)
    return { ok: false, error: wording ?? failure }
  }
}

export function runAction<Allowed extends Gate, Result extends ActionResult>(
  gate: Allowed,
  operation: (me: Gates[Allowed]) => Promise<Result>,
  failure?: string,
): Promise<Result | Refused> {
  return attemptAction<Result | Refused>(async () => {
    const me = await getSessionUser()
    const error = me ? refusal(gate, me) : 'La sessione è scaduta. Accedi di nuovo.'
    return error ? { ok: false, error } : operation(me as Gates[Allowed])
  }, failure)
}
