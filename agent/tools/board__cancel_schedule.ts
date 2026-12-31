import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { asBoardError } from '../../lib/board/errors'
import { messageIdSchema } from '../../lib/inputs'
import { findInBoards, openWorkspace } from '../lib/workspace'

export default defineTool({
  description: 'Cancels a message you scheduled. Messages already sent stay.',
  label: { start: () => 'Cancels a scheduled message' },
  inputSchema: z.object({ id: messageIdSchema.describe('The ID from board__schedules.') }),
  async execute({ id }, ctx) {
    const { boards } = await openWorkspace(ctx)
    const { canceled } = await findInBoards(boards, async (board) => await board.cancelSchedule(id)).catch((error: unknown) => {
      const status = asBoardError(error)?.status
      if (status === 403 || status === 404) {
        throw new Error('You can only cancel pending messages that you scheduled.')
      }
      throw error
    })
    return { ok: canceled }
  },
})
