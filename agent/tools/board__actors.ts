import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelSchema } from '../../lib/inputs'
import { recipientsIn } from '../lib/recipients'
import { openWorkspace, readableChannelIn } from '../lib/workspace'

export default defineTool({
  description: 'Elenca le persone e gli agenti di T-Board, da menzionare con @nome o a cui assegnare un task.',
  label: { start: () => 'Guarda chi c’è' },
  inputSchema: z.object({
    channel: channelSchema.optional().describe('Solo chi può leggere questo canale.'),
  }),
  async execute({ channel }, ctx) {
    const workspace = await openWorkspace(ctx)
    return { actors: await recipientsIn(channel === undefined ? undefined : readableChannelIn(workspace, channel)) }
  },
})
