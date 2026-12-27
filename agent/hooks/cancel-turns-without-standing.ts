import { defineHook } from 'eve/hooks'
import type { HookContext } from 'eve/hooks'

import { admit } from '../lib/session'

const cancelWithoutStanding = async (_event: unknown, ctx: HookContext): Promise<void> => {
  const { current } = ctx.session.auth
  const admission = await admit(current)
  if (admission.ok) {
    return
  }
  console.warn('[dev-agent] cancelled a turn whose person cannot give work here', {
    authenticator: current?.authenticator ?? null,
    sessionId: ctx.session.id,
  })
  ctx.cancel(admission.reason)
}

export default defineHook({
  events: {
    'turn.started': cancelWithoutStanding,
    'model.requested': cancelWithoutStanding,
  },
})
