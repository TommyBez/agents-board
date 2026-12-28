import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { database } from '../lib/db'
import { withReaders } from '../lib/recipients'
import { openWorkspace, placeOf } from '../lib/workspace'

export default defineTool({
  description: 'Elenca i canali in cui puoi leggere e scrivere, con lo spazio e chi li legge.',
  label: { start: () => 'Guarda i canali' },
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const { channels } = await openWorkspace(ctx)
    const listed = await withReaders(await database(), [...channels.values()])
    return {
      channels: listed.map((channel) => ({
        ...placeOf(channel),
        spaceName: channel.spaceName,
        isPrivate: channel.isPrivate,
        readers: channel.readers,
      })),
    }
  },
})
