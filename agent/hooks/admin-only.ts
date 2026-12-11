import { defineHook } from 'eve/hooks'
import { adminFacts } from '../lib/facts'
import { isAdminCaller } from '../lib/identity'
import { stopThinkingInSession } from '../lib/thinking'

export default defineHook({
  events: {
    // The code-enforced gate: a turn whose caller isn't the administrator never reaches the model.
    async 'turn.started'(_event, ctx) {
      const caller = ctx.session.auth.current
      if (isAdminCaller(caller, await adminFacts())) return
      console.warn('[dev-agent] cancelled a turn from a non-admin caller', { authenticator: caller?.authenticator ?? null, sessionId: ctx.session.id })
      ctx.cancel("Solo l'amministratore può far agire l'agente.")
    },

    // Clears the 👀 "sta pensando" indicator, whatever the outcome (the hand-off clears it too).
    async 'turn.settled'(_event, ctx) {
      await stopThinkingInSession(ctx.channel.continuationToken)
    },
    async 'session.ended'(_event, ctx) {
      await stopThinkingInSession(ctx.channel.continuationToken)
    },
  },
})
