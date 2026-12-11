import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { settle } from '../lib/claims'
import { requireAdminThread } from '../lib/tool-guard'

export default defineTool({
  description: "Mette in attesa il task di questo thread con una sola domanda per l'amministratore. La sua risposta nel thread lo riprende.",
  inputSchema: z.object({ question: z.string().trim().min(1).max(500).describe("La domanda per l'amministratore.") }),
  async execute({ question }, ctx) {
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    if (!(await settle(thread, { action: 'block', kind: 'needs_input', text: question }))) return { ok: false, error: 'Questo thread non ha un task preso da te.' }
    return { ok: true }
  },
})
