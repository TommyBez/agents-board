import { defineHook } from 'eve/hooks'
import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing'
import { renewClaim } from '../lib/claims'
import { authorizedTurn } from '../lib/session'
import { finishTurn } from '../lib/turn'

// A single sandbox command can outlast the Board lease.
const renewing = new Map<string, ReturnType<typeof setInterval>>()

function stopRenewing(callId: string): void {
  const timer = renewing.get(callId)
  if (timer) clearInterval(timer)
  renewing.delete(callId)
}

// Keeps the claim on the turn's task alive while Dev works, and settles the task when the turn ends.
export default defineHook({
  events: {
    async 'turn.started'(_event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      if (turn) await renewClaim(turn)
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
