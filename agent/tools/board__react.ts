import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { messageIdSchema } from '../../lib/inputs'
import { REACTIONS } from '../../lib/messages/reactions'
import { openWorkspace, threadIn, writableChannelIn } from '../lib/workspace'

export default defineTool({
  description: 'Aggiunge o toglie una tua reazione a un messaggio.',
  label: { start: () => 'Reagisce a un messaggio' },
  inputSchema: z.object({
    id: messageIdSchema,
    emoji: z.enum(REACTIONS),
    remove: z.boolean().default(false),
  }),
  async execute({ id, emoji, remove }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { message } = await threadIn(workspace, id, { limit: 1 })
    writableChannelIn(workspace, message.channel)
    await workspace.dev.react(id, emoji, { remove })
    return { ok: true }
  },
})
