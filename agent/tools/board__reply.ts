import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { devClient } from '../lib/facts'
import { requireAdminThread } from '../lib/tool-guard'

// Replaces @eve/board's reply: only in the thread the administrator opened to Dev, and only on the
// board (noSync), never copied to a synced platform.
export default defineTool({
  description: "Scrive un breve aggiornamento nel thread su cui stai lavorando. La risposta finale viene pubblicata da sola: non ripeterla qui.",
  inputSchema: z.object({ text: z.string().trim().min(1).max(4_000) }),
  async execute({ text }, ctx) {
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    const dev = await devClient()
    if (!dev) throw new Error('Il board non è raggiungibile.')
    const message = await dev.reply(thread, { text, noSync: true })
    return { ok: true, id: message.id }
  },
})
