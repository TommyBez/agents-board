import { defineAgent, defineDynamic } from 'eve'
import { steered } from 'eve/tools/approval'
import { adminFacts } from './lib/facts'
import { isAdminCaller } from './lib/identity'

const askCallerWhenSteered = steered()

export default defineAgent({
  // A plain AI Gateway model ID, read at runtime so DEV_AGENT_MODEL changes without a rebuild.
  model: defineDynamic(() => process.env.DEV_AGENT_MODEL?.trim() || 'deepseek/deepseek-v4.1-flash-1017'),
  // Every tool call (own, extension, connection) passes here first: only the administrator's turns
  // may act, whatever the model was told. The turn.started hook already cancels other turns.
  approval: async (ctx) => {
    if (!isAdminCaller(ctx.session.auth.current, await adminFacts())) {
      return { type: 'denied', reason: "Solo l'amministratore può far agire l'agente." }
    }
    return askCallerWhenSteered(ctx)
  },
})
