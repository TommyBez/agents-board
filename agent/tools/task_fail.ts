import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { settle } from '../lib/claims'
import { requireAdminThread } from '../lib/tool-guard'

export default defineTool({
  description: 'Chiude come fallito il task di questo thread, con il motivo. Usalo quando non puoi farlo.',
  inputSchema: z.object({ reason: z.string().trim().min(1).max(500).describe('Il motivo, in una riga.') }),
  async execute({ reason }, ctx) {
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    if (!(await settle(thread, { action: 'fail', text: reason }))) return { ok: false, error: 'Questo thread non ha un task preso da te.' }
    return { ok: true }
  },
})
