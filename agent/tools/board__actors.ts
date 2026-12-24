import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { recipientsIn } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput } from '../lib/workspace'

export default defineTool({
  description: 'Elenca le persone e gli agenti di T-Board, da menzionare con @nome o a cui assegnare un task.',
  label: { start: () => 'Guarda chi c’è' },
  inputSchema: z.object({
    channel: placeInput.channel.optional().describe('Solo chi può leggere questo canale. Il nome, senza #.'),
    space: placeInput.space,
  }),
  async execute({ channel, space }, ctx) {
    const workspace = await openWorkspace(ctx)
    return { actors: await recipientsIn(channel === undefined ? null : channelNamed(workspace, { space, channel })) }
  },
})
