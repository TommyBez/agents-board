import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { MAX_TEXT } from '../../lib/board/limits'
import { devClient } from '../lib/facts'
import { requireAdminThread } from '../lib/tool-guard'

export default defineTool({
  description: "Scrive un breve aggiornamento nel thread su cui stai lavorando. La risposta finale viene pubblicata da sola: non ripeterla qui.",
  inputSchema: z.object({ text: z.string().trim().min(1).max(MAX_TEXT) }),
  async execute({ text }, ctx) {
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    const dev = await devClient()
    const message = await dev.reply(thread, { text, noSync: true })
    return { ok: true, id: message.id }
  },
})
