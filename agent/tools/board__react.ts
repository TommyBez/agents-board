import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { messageIdSchema } from '../../lib/inputs'
import { REACTIONS } from '../../lib/messages/reactions'
import { findInBoards, openWorkspace, unreadableThread } from '../lib/workspace'

export default defineTool({
  description: 'Adds or removes your reaction to a message.',
  label: { start: () => 'Reacts to a message' },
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
