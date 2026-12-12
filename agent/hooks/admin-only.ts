import { defineHook } from 'eve/hooks'
import { admit } from '../lib/session'

// The agent's approval policy gates each tool call. This gate keeps the model itself, and the reply
// the board channel would post, out of turns that don't come from the administrator.
export default defineHook({
  events: {
    async 'turn.started'(_event, ctx) {
      const admission = await admit(ctx.session.auth.current)
      if (admission.ok) return
      console.warn('[dev-agent] cancelled a turn without handoff from the administrator', {
        authenticator: ctx.session.auth.current?.authenticator ?? null,
        sessionId: ctx.session.id,
      })
      ctx.cancel(admission.reason)
    },
  },
})
