import { profileActor } from '../../lib/board/connection'
import type { AttemptRef } from '../../lib/dev-agent/records'
import { database } from './db'
import { standingOf } from './standing'
import type { Giver } from './standing'

const HANDOFF_AUTHENTICATOR = 't-board'

const NOT_HANDED = 'This turn was not started by someone who can give work to Dev.'

export interface CallerLike {
  readonly authenticator: string
  readonly attributes: Readonly<Record<string, string | readonly string[]>>
}

export interface Turn {
  giver: Giver
  thread: string
  channel: string
  dispatch: AttemptRef
  claimEpoch: number | null
}

export const giverAuth = (principal: string, { giver, thread, channel, dispatch, claimEpoch }: Turn) =>
  ({
    authenticator: HANDOFF_AUTHENTICATOR,
    issuer: HANDOFF_AUTHENTICATOR,
    principalType: 'user',
    principalId: profileActor(principal, giver.handle),
    subject: giver.handle,
    attributes: {
      handle: giver.handle,
      userId: giver.userId,
      dispatch: dispatch.id,
      attempt: dispatch.attempt,
      channel,
      thread,
      ...(claimEpoch === null ? {} : { claimEpoch: String(claimEpoch) }),
    },
  }) as const

const filled = (value: string | readonly string[] | undefined): value is string => typeof value === 'string' && value !== ''

export const authorizedTurn = (caller: CallerLike | null | undefined): Turn | null => {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR) {
    return null
  }
  const { userId, handle, thread, channel, dispatch, attempt, claimEpoch } = caller.attributes
  if (!filled(userId) || !filled(handle) || !filled(thread) || !filled(channel) || !filled(dispatch) || !filled(attempt)) {
    return null
  }
  const epoch = typeof claimEpoch === 'string' ? Number(claimEpoch) : null
  if (claimEpoch !== undefined && (epoch === null || epoch < 1 || !Number.isSafeInteger(epoch))) {
    return null
  }
  return { giver: { userId, handle }, thread, channel, dispatch: { id: dispatch, attempt }, claimEpoch: epoch }
}

export const admit = async (caller: CallerLike | null | undefined): Promise<{ ok: true } | { ok: false; reason: string }> => {
  const turn = authorizedTurn(caller)
  return turn ? await standingOf(await database(), turn.giver.userId, turn.channel) : { ok: false, reason: NOT_HANDED }
}

export const admittedTurn = (caller: CallerLike | null | undefined): Turn => {
  const turn = authorizedTurn(caller)
  if (!turn) {
    throw new Error(NOT_HANDED)
  }
  return turn
}
