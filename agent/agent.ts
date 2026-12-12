import { defineAgent, defineDynamic } from 'eve'
import { steered } from 'eve/tools/approval'
import { admit } from './lib/session'

const askCallerWhenSteered = steered()

export default defineAgent({
  // A plain AI Gateway model ID, read at runtime so DEV_AGENT_MODEL changes without a rebuild.
  model: defineDynamic(() => process.env.DEV_AGENT_MODEL?.trim() || 'deepseek/deepseek-v4.1-flash-1017'),
  // Every tool call (own, extension, connection) passes here first, and again after a person
  // approves it: only the administrator's turns may act, whatever the model was told.
  approval: async (ctx) => {
    const admission = await admit(ctx.session.auth.current)
    return admission.ok ? askCallerWhenSteered(ctx) : { type: 'denied', reason: admission.reason }
  },
})
