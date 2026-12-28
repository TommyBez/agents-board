import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { recipientsIn } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput, readableChannelIn } from '../lib/workspace'

export default defineTool({
  description: 'Elenca le persone e gli agenti che leggono un canale, da menzionare con @nome o a cui assegnare un task.',
  label: { start: () => 'Guarda chi c’è' },
  inputSchema: z.object({
    channel: placeInput.channel.optional().describe('Il nome del canale, senza #. Senza, quello del thread su cui lavori.'),
    space: placeInput.space,
  }),
  async execute({ channel, space }, ctx) {
    const workspace = await openWorkspace(ctx)
    return {
      actors: await recipientsIn(
        channel === undefined ? readableChannelIn(workspace, workspace.turn.channel) : channelNamed(workspace, { space, channel })
      ),
    }
  },
})
