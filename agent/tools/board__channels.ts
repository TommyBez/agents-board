import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { devWorksIn } from '../../lib/dev-agent/identity'
import { openWorkspace, placeOf } from '../lib/workspace'

export default defineTool({
  description: "Elenca i canali che puoi leggere, cioè quelli dell'amministratore, con il loro spazio, e dice in quali puoi scrivere.",
  label: { start: () => 'Guarda i canali' },
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const { channels } = await openWorkspace(ctx)
    return {
      channels: [...channels.values()].map((channel) => ({
        ...placeOf(channel),
        spaceName: channel.spaceName,
        isPrivate: channel.isPrivate,
        canWrite: devWorksIn(channel),
      })),
    }
  },
})
