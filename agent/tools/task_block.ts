import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { askQuestion } from '../lib/claims'
import { admittedTurn } from '../lib/session'
import { NOT_YOURS, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: [
    'Blocks the task of this thread with a single question, posted in the thread with a mention of whoever gave you the work.',
    'The answer from anyone who can give you work resumes it.',
    'Then end the turn with board__no_reply: the question is already in the thread.',
  ].join(' '),
  label: { start: () => 'Asks a question' },
  inputSchema: z.object({ question: taskAnswer.describe('The question for whoever gave you the work.') }),
  async execute({ question }, ctx) {
    return (await askQuestion(admittedTurn(ctx.session.auth.current), question)) ? { ok: true } : NOT_YOURS
  },
})
