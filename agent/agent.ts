import { defineAgent, defineDynamic } from 'eve'
import { steered } from 'eve/tools/approval'

import { admit } from './lib/session'

const askCallerWhenSteered = steered()

export default defineAgent({
  model: defineDynamic(() => (process.env.DEV_AGENT_MODEL ?? '').trim() || 'deepseek/deepseek-v4.1-flash-1017'),
  approval: async (ctx) => {
    const admission = await admit(ctx.session.auth.current)
    return admission.ok ? await askCallerWhenSteered(ctx) : { type: 'denied', reason: admission.reason }
  },
})
