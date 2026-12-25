import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { isInternalChannel } from '../../lib/channels/policy'
import { openWorkspace } from '../lib/workspace'

export default defineTool({
  description: "Elenca i canali che puoi leggere, cioè quelli dell'amministratore, e dice in quali puoi scrivere.",
  label: { start: () => 'Guarda i canali' },
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const { channels } = await openWorkspace(ctx)
    return { channels: [...channels.values()].map((channel) => ({ ...channel, canWrite: isInternalChannel(channel.path) })) }
  },
})
