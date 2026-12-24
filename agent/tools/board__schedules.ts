import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelNamed, openWorkspace, placeInput, seenSchedule } from '../lib/workspace'

export default defineTool({
  description: 'Elenca i messaggi programmati in un canale o, senza `channel`, in tutti i canali che puoi leggere.',
  label: { start: () => 'Guarda i messaggi programmati' },
  inputSchema: z.object({ channel: placeInput.channel.optional(), space: placeInput.space }),
  async execute({ channel, space }, ctx) {
    const workspace = await openWorkspace(ctx)
    const schedules = await workspace.dev.schedules(
      channel === undefined ? {} : { channel: channelNamed(workspace, { space, channel }).path }
    )
    return {
      schedules: schedules.flatMap((schedule) => {
        const where = workspace.channels.get(schedule.channel)
        return where ? [seenSchedule(schedule, where)] : []
      }),
    }
  },
})
