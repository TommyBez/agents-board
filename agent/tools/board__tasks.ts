import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { cursorSchema } from '../../lib/inputs'
import { taskAssignee } from '../../lib/tasks/permissions'
import { TASK_STATES } from '../../lib/tasks/state'
import { channelNamed, openWorkspace, placeInput, placeOf, seenMessage, seenTask } from '../lib/workspace'

export default defineTool({
  description: 'Elenca i task di un canale o, senza `channel`, di tutti i canali che puoi leggere.',
  label: { start: () => 'Guarda i task' },
  inputSchema: z.object({
    channel: placeInput.channel.optional(),
    space: placeInput.space,
    state: z.enum(['open', 'all', ...TASK_STATES]).default('open'),
    after: cursorSchema.optional().describe('Il valore `next` della lettura precedente.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ channel, space, state, after, limit }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { tasks, cursor } = await workspace.dev.tasks.list({
      ...(channel === undefined ? {} : { channel: channelNamed(workspace, { space, channel }).path }),
      state,
      after,
      limit,
    })
    return {
      tasks: tasks.flatMap(({ message, replies }) => {
        const where = workspace.channels.get(message.channel)
        return where
          ? [
              {
                ...seenMessage(message, workspace.facts),
                ...placeOf(where),
                task: seenTask(message),
                assignee: taskAssignee(message),
                replies,
              },
            ]
          : []
      }),
      next: tasks.length === limit ? cursor : null,
    }
  },
})
