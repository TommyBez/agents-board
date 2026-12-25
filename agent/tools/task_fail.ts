import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { settleTask, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: 'Chiude come fallito il task di questo thread, con il motivo. Usalo quando non puoi farlo.',
  label: { start: () => 'Chiude il task' },
  inputSchema: z.object({ reason: taskAnswer.describe('Il motivo, in una riga.') }),
  async execute({ reason }, ctx) {
    return await settleTask(ctx.session.auth.current, async (task) => await task.fail(reason))
  },
})
