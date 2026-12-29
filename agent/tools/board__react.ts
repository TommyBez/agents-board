import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { messageIdSchema } from '../../lib/inputs'
import { REACTIONS } from '../../lib/messages/reactions'
import { findInBoards, openWorkspace, unreadableThread } from '../lib/workspace'

export default defineTool({
  description: 'Aggiunge o toglie una tua reazione a un messaggio.',
  label: { start: () => 'Reagisce a un messaggio' },
  inputSchema: z.object({
    id: messageIdSchema,
    emoji: z.enum(REACTIONS),
    remove: z.boolean().default(false),
  }),
  async execute({ id, emoji, remove }, ctx) {
    const { boards } = await openWorkspace(ctx)
    await findInBoards(boards, async (board) => await board.react(id, emoji, { remove })).catch(unreadableThread)
    return { ok: true }
  },
})
