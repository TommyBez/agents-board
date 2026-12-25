import { defineHook } from 'eve/hooks'

import { refusalFor } from '../lib/session'

export default defineHook({
  events: {
    async 'turn.started'(_event, ctx) {
      const reason = await refusalFor(ctx.session.auth.current)
      if (reason === null) {
        return
      }
      console.warn('[dev-agent] cancelled a turn without handoff from the administrator', {
        authenticator: ctx.session.auth.current?.authenticator ?? null,
        sessionId: ctx.session.id,
      })
      ctx.cancel(reason)
    },
  },
})
