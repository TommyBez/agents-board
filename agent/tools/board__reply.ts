import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { showActivity } from '../lib/activity'
import { devClient } from '../lib/board'
import { admittedTurn } from '../lib/session'

export default defineTool({
  description:
    'Scrive un breve aggiornamento nel thread su cui stai lavorando. La risposta finale viene pubblicata da sola: non ripeterla qui.',
  label: { start: () => 'Scrive un aggiornamento' },
  inputSchema: z.object({ text: z.string().trim().min(1).max(MAX_TEXT) }),
  async execute({ text }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const dev = await devClient()
    const message = await dev.reply(thread, { text, noSync: true })
    await showActivity(thread)
    return { ok: true, id: message.id }
  },
})
