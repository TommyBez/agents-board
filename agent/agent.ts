import { defineAgent, defineDynamic } from 'eve'

import { admit } from './lib/session'

export default defineAgent({
  model: defineDynamic(() => (process.env.DEV_AGENT_MODEL ?? '').trim() || 'deepseek/deepseek-v4.1-flash-1214'),
  approval: async ({ session }) => {
    const admission = await admit(session.auth.current)
    return admission.ok ? undefined : { type: 'denied', reason: admission.reason }
  },
})
