import { profileActor, sameActor } from '../../lib/board/connection'
import { channelVisibility } from '../../lib/channels/visibility'
import type { AttemptRef } from '../../lib/dev-agent/records'
import { adminFacts, hasAdmin, type ActiveAdmin, type AdminFacts } from './admin'
import { requireDatabase } from './db'

// The session identity the app's handoff gives a turn: the administrator, and the thread and
// delivery attempt they authorized.
const HANDOFF_AUTHENTICATOR = 'bacheca'

const ADMIN_ONLY = "Solo l'amministratore può far agire l'agente."

export interface CallerLike {
  readonly authenticator: string
  readonly principalId: string
  readonly attributes: Readonly<Record<string, string | readonly string[]>>
}

export interface Turn {
  thread: string
  channel: string
  dispatch: AttemptRef
  claimEpoch: number | null
}

function adminActorId(facts: ActiveAdmin): string {
  return profileActor(facts.appPrincipal, facts.adminHandle)
}

export function isAdminCaller(caller: CallerLike | null | undefined, facts: AdminFacts): facts is ActiveAdmin {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR || !hasAdmin(facts)) return false
  const { role, handle, userId } = caller.attributes
  return (
    role === 'admin' &&
    typeof handle === 'string' && sameActor(handle, facts.adminHandle) &&
    typeof userId === 'string' && sameActor(userId, facts.adminUserId) &&
    sameActor(caller.principalId, adminActorId(facts))
  )
}

// Only the claim epoch travels with the session. The Board proof stays in Postgres.
export function adminAuth(facts: ActiveAdmin, turn: Turn) {
  return {
    authenticator: HANDOFF_AUTHENTICATOR,
    issuer: HANDOFF_AUTHENTICATOR,
    principalType: 'user',
    principalId: adminActorId(facts),
    subject: facts.adminHandle,
    attributes: {
      role: 'admin',
      handle: facts.adminHandle,
      userId: facts.adminUserId,
      dispatch: turn.dispatch.id,
      attempt: turn.dispatch.attempt,
      channel: turn.channel,
      thread: turn.thread,
      ...(turn.claimEpoch === null ? {} : { claimEpoch: String(turn.claimEpoch) }),
    },
  } as const
}

export function authorizedTurn(caller: CallerLike | null | undefined): Turn | null {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR) return null
  const { thread, channel, dispatch, attempt, claimEpoch } = caller.attributes
  if (typeof thread !== 'string' || !thread || typeof channel !== 'string' || !channel) return null
  if (typeof dispatch !== 'string' || !dispatch || typeof attempt !== 'string' || !attempt) return null
  const epoch = typeof claimEpoch === 'string' ? Number(claimEpoch) : null
  if (claimEpoch !== undefined && (!epoch || epoch < 1 || !Number.isSafeInteger(epoch))) return null
  return { thread, channel, dispatch: { id: dispatch, attempt }, claimEpoch: epoch }
}

/**
 * Whether the caller may act now: the current administrator, in a channel they can still read.
 * The agent's approval policy asks this for every tool call, again after a person approves one,
 * and the turn hook for every turn. Nothing else checks.
 */
export async function admit(caller: CallerLike | null | undefined): Promise<{ ok: true; turn: Turn } | { ok: false; reason: string }> {
  const turn = authorizedTurn(caller)
  const facts = await adminFacts()
  if (!turn || !isAdminCaller(caller, facts)) return { ok: false, reason: ADMIN_ONLY }
  const visibility = await channelVisibility(await requireDatabase(), turn.channel, facts.adminUserId)
  if (visibility === 'archived') return { ok: false, reason: `#${turn.channel} è stato archiviato.` }
  if (visibility === 'forbidden') return { ok: false, reason: "L'amministratore non ha più accesso a questo canale." }
  return { ok: true, turn }
}

/** The turn of a tool call that admit() let through. */
export function admittedTurn(caller: CallerLike | null | undefined): Turn {
  const turn = authorizedTurn(caller)
  if (!turn) throw new Error(ADMIN_ONLY)
  return turn
}
