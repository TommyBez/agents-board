import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { settleTask, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: 'Marks the task of this thread as failed, with the reason. Use it when you cannot do the work.',
  label: { start: () => 'Closes the task' },
  inputSchema: z.object({ reason: taskAnswer.describe('The reason, in one line.') }),
  async execute({ reason }, ctx) {
    return await settleTask(ctx.session.auth.current, { action: 'fail', text: reason })
  },
})
