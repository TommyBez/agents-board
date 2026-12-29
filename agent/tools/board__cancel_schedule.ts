import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { asBoardError } from '../../lib/board/errors'
import { messageIdSchema } from '../../lib/inputs'
import { findInBoards, openWorkspace } from '../lib/workspace'

export default defineTool({
  description: 'Annulla un messaggio che hai programmato tu. I messaggi già inviati restano.',
  label: { start: () => 'Annulla un messaggio programmato' },
  inputSchema: z.object({ id: messageIdSchema.describe("L'ID da board__schedules.") }),
  async execute({ id }, ctx) {
    const { boards } = await openWorkspace(ctx)
    const { canceled } = await findInBoards(boards, async (board) => await board.cancelSchedule(id)).catch((error: unknown) => {
      const status = asBoardError(error)?.status
      if (status === 403 || status === 404) {
        throw new Error('Puoi annullare solo i messaggi in attesa che hai programmato tu.')
      }
      throw error
    })
    return { ok: canceled }
  },
})
