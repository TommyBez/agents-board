import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { DEV_PROFILE } from '../../lib/agents'
import { scheduleAuthor } from '../../lib/board/actors'
import { messageIdSchema } from '../../lib/inputs'
import { openWorkspace } from '../lib/workspace'

export default defineTool({
  description: 'Annulla un messaggio che hai programmato tu. I messaggi già inviati restano.',
  label: { start: () => 'Annulla un messaggio programmato' },
  inputSchema: z.object({ id: messageIdSchema.describe("L'ID da board__schedules.") }),
  async execute({ id }, ctx) {
    const { dev } = await openWorkspace(ctx)
    const schedules = await dev.schedules()
    const schedule = schedules.find((item) => item.id === id)
    if (!schedule || scheduleAuthor(schedule) !== DEV_PROFILE) {
      throw new Error('Puoi annullare solo i messaggi in attesa che hai programmato tu.')
    }
    const { canceled } = await dev.cancelSchedule(id)
    return { ok: canceled }
  },
})
