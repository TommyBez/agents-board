import { call } from 'eve/events'
import { defineHook } from 'eve/hooks'

import { keepActivity, stopActivity } from '../lib/activity'
import { authorizedTurn } from '../lib/session'

const SUSPENDS_THE_PROCESS = 'sleep'

export default defineHook({
  events: {
    async 'model.requested'(event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      if (turn) {
        await keepActivity(event.data.runId, turn.thread)
      }
    },

    'model.settled'(event) {
      stopActivity(event.data.runId)
    },

    async 'call.started'(event, ctx) {
      const turn = authorizedTurn(ctx.session.auth.current)
      const started = call(ctx.view, event.data.callId)
      if (!turn || !started || started.taskId !== undefined || started.name === SUSPENDS_THE_PROCESS) {
        return
      }
      await keepActivity(event.data.callId, turn.thread, started.hidden ? undefined : started.label)
    },

    'call.settled'(event) {
      stopActivity(event.data.callId)
    },
  },
})
