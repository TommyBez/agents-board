import type { SessionAuthContext } from 'eve/context'
import type { HookContext } from 'eve/hooks'
import { z } from 'zod'

import { profileActor, sameActor } from '../../lib/board/connection'
import { channelVisibility, INTERNAL_SCOPE } from '../../lib/channels/visibility'
import { adminFacts } from './admin'
import type { AdminFacts } from './admin'
import { database } from './db'

const HANDOFF_AUTHENTICATOR = 't-board'

export const ADMIN_ONLY = "Solo l'amministratore può far agire l'agente."

type Caller = SessionAuthContext | null | undefined

const reference = z.string().min(1)

const turnSchema = z.object({
  dispatch: reference,
  attempt: reference,
  channel: reference,
  thread: reference,
  claimEpoch: z
    .string()
    .transform(Number)
    .pipe(z.int().min(1))
    .optional()
    .transform((epoch) => epoch ?? null),
})

export type Turn = z.infer<typeof turnSchema>

export const authorizedTurn = (caller: Caller): Turn | null =>
  caller?.authenticator === HANDOFF_AUTHENTICATOR ? (turnSchema.safeParse(caller.attributes).data ?? null) : null

export const onTurn =
  <Event>(handle: (turn: Turn, event: Event, ctx: HookContext) => Promise<void>) =>
  async (event: Event, ctx: HookContext): Promise<void> => {
    const turn = authorizedTurn(ctx.session.auth.current)
    if (turn) {
      await handle(turn, event, ctx)
    }
  }

const adminActorId = (facts: AdminFacts): string => profileActor(facts.appPrincipal, facts.adminHandle)

export const isAdminCaller = (caller: Caller, facts: AdminFacts | null): facts is AdminFacts => {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR || !facts) {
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

export const adminAuth = (facts: AdminFacts, { claimEpoch, ...delivery }: Turn): SessionAuthContext => ({
  authenticator: HANDOFF_AUTHENTICATOR,
  issuer: HANDOFF_AUTHENTICATOR,
  principalType: 'user',
  principalId: adminActorId(facts),
  subject: facts.adminHandle,
  attributes: {
    handle: facts.adminHandle,
    userId: facts.adminUserId,
    ...delivery,
    ...(claimEpoch === null ? {} : { claimEpoch: String(claimEpoch) }),
  },
})

export const refusalFor = async (caller: Caller): Promise<string | null> => {
  const turn = authorizedTurn(caller)
  const facts = await adminFacts()
  if (!turn || !isAdminCaller(caller, facts)) {
    return ADMIN_ONLY
  }
  const visibility = await channelVisibility(await database(), turn.channel, facts.adminUserId, INTERNAL_SCOPE)
  if (visibility === 'archived') {
    return `#${turn.channel} è stato archiviato.`
  }
  return visibility === 'forbidden' ? "L'amministratore non ha più accesso a questo canale." : null
}
