import { profileActor, sameActor } from '../../lib/board/connection'
import { channelVisibility, INTERNAL_SCOPE } from '../../lib/channels/visibility'
import type { AttemptRef } from '../../lib/dev-agent/records'
import { adminFacts, hasAdmin } from './admin'
import type { ActiveAdmin, AdminFacts } from './admin'
import { database } from './db'

const HANDOFF_AUTHENTICATOR = 't-board'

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

const adminActorId = (facts: ActiveAdmin): string => profileActor(facts.appPrincipal, facts.adminHandle)

export const isAdminCaller = (caller: CallerLike | null | undefined, facts: AdminFacts): facts is ActiveAdmin => {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR || !hasAdmin(facts)) {
    return false
  }
  const { handle, userId } = caller.attributes
  return (
    typeof handle === 'string' &&
    sameActor(handle, facts.adminHandle) &&
    typeof userId === 'string' &&
    sameActor(userId, facts.adminUserId) &&
    sameActor(caller.principalId, adminActorId(facts))
  )
}

export const adminAuth = (facts: ActiveAdmin, turn: Turn) =>
  ({
    authenticator: HANDOFF_AUTHENTICATOR,
    issuer: HANDOFF_AUTHENTICATOR,
    principalType: 'user',
    principalId: adminActorId(facts),
    subject: facts.adminHandle,
    attributes: {
      handle: facts.adminHandle,
      userId: facts.adminUserId,
      dispatch: turn.dispatch.id,
      attempt: turn.dispatch.attempt,
      channel: turn.channel,
      thread: turn.thread,
      ...(turn.claimEpoch === null ? {} : { claimEpoch: String(turn.claimEpoch) }),
    },
  }) as const

export const authorizedTurn = (caller: CallerLike | null | undefined): Turn | null => {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR) {
    return null
  }
  const { thread, channel, dispatch, attempt, claimEpoch } = caller.attributes
  if (typeof thread !== 'string' || !thread || typeof channel !== 'string' || !channel) {
    return null
  }
  if (typeof dispatch !== 'string' || !dispatch || typeof attempt !== 'string' || !attempt) {
    return null
  }
  const epoch = typeof claimEpoch === 'string' ? Number(claimEpoch) : null
  if (claimEpoch !== undefined && (epoch === null || epoch < 1 || !Number.isSafeInteger(epoch))) {
    return null
  }
  return { thread, channel, dispatch: { id: dispatch, attempt }, claimEpoch: epoch }
}

export const admit = async (caller: CallerLike | null | undefined): Promise<{ ok: true } | { ok: false; reason: string }> => {
  const turn = authorizedTurn(caller)
  const facts = await adminFacts()
  if (!turn || !isAdminCaller(caller, facts)) {
    return { ok: false, reason: ADMIN_ONLY }
  }
  const visibility = await channelVisibility(await database(), turn.channel, facts.adminUserId, INTERNAL_SCOPE)
  if (visibility === 'archived') {
    return { ok: false, reason: `#${turn.channel} è stato archiviato.` }
  }
  if (visibility === 'forbidden') {
    return { ok: false, reason: "L'amministratore non ha più accesso a questo canale." }
  }
  return { ok: true }
}

export const admittedTurn = (caller: CallerLike | null | undefined): Turn => {
  const turn = authorizedTurn(caller)
  if (!turn) {
    throw new Error(ADMIN_ONLY)
  }
  return turn
}

export const adminTurn = (caller: CallerLike | null | undefined, facts: AdminFacts): { turn: Turn; adminUserId: string } => {
  const turn = authorizedTurn(caller)
  if (!turn || !isAdminCaller(caller, facts)) {
    throw new Error(ADMIN_ONLY)
  }
  return { turn, adminUserId: facts.adminUserId }
}
