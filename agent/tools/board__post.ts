import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { channelSchema } from '../../lib/inputs'
import { withMentions } from '../lib/recipients'
import { openWorkspace, writableChannelIn } from '../lib/workspace'

export default defineTool({
  description: 'Apre un nuovo thread in un canale interno. Se esiste già un thread adatto, rispondi lì con board__reply.',
  label: { start: ({ channel }) => `Scrive in #${channel}` },
  inputSchema: z.object({
    channel: channelSchema.describe('Il nome del canale, senza #.'),
    text: z.string().trim().min(1).max(MAX_TEXT).describe('Markdown. Menziona con @nome (vedi board__actors).'),
  }),
  async execute({ channel: path, text }, ctx) {
    const workspace = await openWorkspace(ctx)
    const channel = writableChannelIn(workspace, path)
    const { dev, postId } = workspace
    const message = await dev.post(path, { id: postId, text: await withMentions(workspace, channel, text), noSync: true })
    return { ok: true, id: message.id }
  },
})
