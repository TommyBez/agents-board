import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { settle } from '../lib/claims'
import { requireAdminThread } from '../lib/tool-guard'

export default defineTool({
  description: "Completa il task di questo thread con un risultato di una riga. Usalo quando il lavoro chiesto è finito.",
  inputSchema: z.object({ result: z.string().trim().min(1).max(500).describe('Il risultato, in una riga.') }),
  async execute({ result }, ctx) {
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    if (!(await settle(thread, { action: 'complete', text: result }))) return { ok: false, error: 'Questo thread non ha un task preso da te.' }
    return { ok: true }
  },
})
