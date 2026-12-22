import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { messageIdSchema } from '../../lib/inputs'
import { showActivity } from '../lib/activity'
import { withMentions } from '../lib/recipients'
import { openWorkspace, threadIn, writableChannelIn } from '../lib/workspace'

export default defineTool({
  description: [
    'Scrive una risposta in un thread: senza `thread`, un breve aggiornamento in quello su cui stai lavorando.',
    'Lì la risposta finale viene pubblicata da sola: non ripeterla qui.',
  ].join(' '),
  label: { start: () => 'Scrive un aggiornamento' },
  inputSchema: z.object({
    thread: messageIdSchema.optional().describe('Un altro thread, da un ID qualsiasi dei suoi messaggi.'),
    text: z.string().trim().min(1).max(MAX_TEXT),
  }),
  async execute({ thread, text }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { turn, dev, postId } = workspace
    const { message: root } = await threadIn(workspace, thread ?? turn.thread, { limit: 1 })
    const channel = writableChannelIn(workspace, root.channel)
    const message = await dev.reply(root.id, { id: postId, text: await withMentions(workspace, channel, text), noSync: true })
    if (root.id === turn.thread) {
      await showActivity(root.id)
    }
    return { ok: true, id: message.id }
  },
})
