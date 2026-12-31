import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { recipientsIn } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput, readableChannelIn } from '../lib/workspace'

export default defineTool({
  description: 'Lists the people and agents who read a channel, to mention with @name or assign a task to.',
  label: { start: () => 'Checks who is here' },
  inputSchema: z.object({
    channel: placeInput.channel
      .optional()
      .describe('The channel name, without #. Without it, the channel of the thread you are working on.'),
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
