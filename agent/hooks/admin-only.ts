import { defineHook } from 'eve/hooks'
import { LEASE_CHECK_MS, renewClaim } from '../lib/claims'
import { adminFacts } from '../lib/facts'
import { authorizedTurn, isAdminCaller } from '../lib/identity'
import { finishTurn } from '../lib/turn'

// A single sandbox command can outlast the Board lease.
const renewing = new Map<string, ReturnType<typeof setInterval>>()

function stopRenewing(callId: string): void {
  const timer = renewing.get(callId)
  if (timer) clearInterval(timer)
  renewing.delete(callId)
}

export default defineHook({
  events: {
    async 'turn.started'(_event, ctx) {
      const caller = ctx.session.auth.current
      const turn = authorizedTurn(caller)
      if (!turn || !isAdminCaller(caller, await adminFacts())) {
        console.warn('[dev-agent] cancelled a turn without handoff from the administrator', { authenticator: caller?.authenticator ?? null, sessionId: ctx.session.id })
        ctx.cancel("Solo l'amministratore può far agire l'agente.")
        return
      }
      await renewClaim(turn)
    },

    async 'call.started'(event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      if (!turn || turn.claimEpoch === null) return
      await renewClaim(turn)
      stopRenewing(event.data.callId)
      renewing.set(event.data.callId, setInterval(() => void renewClaim(turn), LEASE_CHECK_MS))
    },

    async 'call.settled'(event, ctx) {
      stopRenewing(event.data.callId)
      const turn = authorizedTurn(ctx.session.auth.current)
      if (turn) await renewClaim(turn)
    },

    async 'turn.paused'(_event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      if (turn) await finishTurn(turn, 'paused')
    },

    async 'turn.settled'(event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      if (turn) await finishTurn(turn, event.data.outcome)
    },
  },
})
