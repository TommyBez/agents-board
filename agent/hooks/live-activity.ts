import { call } from 'eve/events'
import { defineHook } from 'eve/hooks'

import { ACTIVITY_REPEAT_MS } from '../../lib/dev-agent/timing'
import { showActivity } from '../lib/activity'
import { repeat, stopRepeating } from '../lib/repeat'
import { onTurn } from '../lib/session'

const SUSPENDS_THE_PROCESS = 'sleep'

export default defineHook({
  events: {
    'model.requested': onTurn(async ({ thread }, event) => {
      await repeat(event.data.runId, ACTIVITY_REPEAT_MS, showActivity, thread)
    }),

    'model.settled'(event) {
      stopRepeating(event.data.runId)
    },

    'call.started': onTurn(async ({ thread }, event, ctx) => {
      const started = call(ctx.view, event.data.callId)
      if (!started || started.taskId !== undefined || started.name === SUSPENDS_THE_PROCESS) {
        return
      }
      await repeat(event.data.callId, ACTIVITY_REPEAT_MS, showActivity, thread, started.hidden ? undefined : started.label)
    }),

    'call.settled'(event) {
      stopRepeating(event.data.callId)
    },
  },
})
