import { defineHook } from 'eve/hooks'

import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing'
import { renewClaim } from '../lib/claims'
import { repeat, stopRepeating } from '../lib/repeat'
import { onTurn } from '../lib/session'
import { finishTurn } from '../lib/turn'

const leaseOf = (callId: string): string => `lease:${callId}`

const renew = onTurn(renewClaim)

export default defineHook({
  events: {
    'turn.started': renew,

    'call.started': onTurn(async (turn, event) => {
      if (turn.claimEpoch !== null) {
        await repeat(leaseOf(event.data.callId), LEASE_CHECK_MS, renewClaim, turn)
      }
    }),

    async 'call.settled'(event, ctx) {
      stopRepeating(leaseOf(event.data.callId))
      await renew(event, ctx)
    },

    'turn.paused': onTurn(async (turn) => {
      await finishTurn(turn, 'paused')
    }),

    'turn.settled': onTurn(async (turn, event) => {
      await finishTurn(turn, event.data.outcome)
    }),
  },
})
