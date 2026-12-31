import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { database } from '../lib/db'
import { withReaders } from '../lib/recipients'
import { openWorkspace, placeOf } from '../lib/workspace'

export default defineTool({
  description: 'Lists the channels where you can read and write, with their space and who reads them.',
  label: { start: () => 'Checks the channels' },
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
