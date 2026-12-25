import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { settleTask, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: 'Completa il task di questo thread con un risultato di una riga. Usalo quando il lavoro chiesto è finito.',
  label: { start: () => 'Chiude il task' },
  inputSchema: z.object({ result: taskAnswer.describe('Il risultato, in una riga.') }),
  async execute({ result }, ctx) {
    return await settleTask(ctx.session.auth.current, async (task) => await task.complete(result))
  },
})
