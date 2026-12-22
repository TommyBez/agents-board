import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelSchema } from '../../lib/inputs'
import { openWorkspace, readableChannelIn, seenSchedule } from '../lib/workspace'

export default defineTool({
  description: 'Elenca i messaggi programmati in un canale o, senza `channel`, in tutti i canali che puoi leggere.',
  label: { start: () => 'Guarda i messaggi programmati' },
  inputSchema: z.object({ channel: channelSchema.optional() }),
  async execute({ channel }, ctx) {
    const workspace = await openWorkspace(ctx)
    const schedules = await workspace.dev.schedules(channel === undefined ? {} : { channel: readableChannelIn(workspace, channel).path })
    return { schedules: schedules.filter((schedule) => workspace.channels.has(schedule.channel)).map(seenSchedule) }
  },
})
