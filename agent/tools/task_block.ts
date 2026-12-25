import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { settleTask, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description:
    "Mette in attesa il task di questo thread con una sola domanda per l'amministratore. La sua risposta nel thread lo riprende.",
  label: { start: () => 'Mette il task in attesa' },
  inputSchema: z.object({ question: taskAnswer.describe("La domanda per l'amministratore.") }),
  async execute({ question }, ctx) {
    return await settleTask(ctx.session.auth.current, async (task) => await task.block(question, { kind: 'needs_input' }))
  },
})
