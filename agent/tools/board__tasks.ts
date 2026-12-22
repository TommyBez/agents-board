import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelSchema, cursorSchema } from '../../lib/inputs'
import { taskAssignee } from '../../lib/tasks/policy'
import { TASK_STATES } from '../../lib/tasks/state'
import { openWorkspace, readableChannelIn, seenMessage, seenTask } from '../lib/workspace'

export default defineTool({
  description: 'Elenca i task di un canale o, senza `channel`, di tutti i canali che puoi leggere.',
  label: { start: () => 'Guarda i task' },
  inputSchema: z.object({
    channel: channelSchema.optional(),
    state: z.enum(['open', 'all', ...TASK_STATES]).default('open'),
    after: cursorSchema.optional().describe('Il valore `next` della lettura precedente.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ channel, state, after, limit }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { tasks, cursor } = await workspace.dev.tasks.list({
      ...(channel === undefined ? {} : { channel: readableChannelIn(workspace, channel).path }),
      state,
      after,
      limit,
    })
    return {
      tasks: tasks
        .filter(({ message }) => workspace.channels.has(message.channel))
        .map(({ message, replies }) => ({
          ...seenMessage(message, workspace.facts),
          channel: message.channel,
          task: seenTask(message),
          assignee: taskAssignee(message),
          replies,
        })),
      next: tasks.length === limit ? cursor : null,
    }
  },
})
