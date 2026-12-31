import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { settleTask, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: 'Completes the task of this thread with a one-line result. Use it when the requested work is done.',
  label: { start: () => 'Closes the task' },
  inputSchema: z.object({ result: taskAnswer.describe('The result, in one line.') }),
  async execute({ result }, ctx) {
    return await settleTask(ctx.session.auth.current, { action: 'complete', text: result })
  },
})
