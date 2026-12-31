import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '../../lib/accounts/handles'
import { profileActor } from '../../lib/board/connection'
import { MAX_TASK_TEXT } from '../../lib/board/limits'
import { messageIdSchema } from '../../lib/inputs'
import { fieldLabels, MAX_PROJECT, PRIORITIES, validFields } from '../../lib/tasks/labels'
import { MAX_NEEDS } from '../../lib/tasks/limits'
import { assigneeIn, withMentions } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput } from '../lib/workspace'

export default defineTool({
  description: [
    'Creates a task in a channel, for a person, for an agent, or for whoever wants to take it.',
    'Write the text for someone who knows nothing: what to do, what is out of scope, and how to tell it is finished.',
    'You cannot assign it to yourself: your tasks are created by whoever can give you work.',
  ].join(' '),
  label: { start: ({ channel }) => `Creates a task in #${channel}` },
  inputSchema: z.object({
    ...placeInput,
    text: z.string().trim().min(1).max(MAX_TASK_TEXT),
    assignee: z
      .string()
      .min(1)
      .max(MAX_HANDLE_INPUT)
      .optional()
      .describe('The name from board__actors. Without it, the task is unassigned.'),
    needs: z.array(messageIdSchema).max(MAX_NEEDS).default([]).describe('The IDs of tasks in the same channel to finish first.'),
    fields: z
      .object({
        project: z.string().trim().max(MAX_PROJECT).default(''),
        priority: z.enum(PRIORITIES).default('normal'),
        due: z.string().max(10).default('').describe('The due date, as YYYY-MM-DD.'),
      })
      .refine(validFields, 'Project, priority or due date is invalid.')
      .optional(),
  }),
  async execute({ text, assignee, needs, fields, ...target }, ctx) {
    const workspace = await openWorkspace(ctx)
    const channel = channelNamed(workspace, target)
    const { postId } = workspace
    const { task } = await workspace.dev(channel).tasks.create(channel.path, {
      id: postId,
      text: await withMentions(workspace, channel, text),
      for: assignee === undefined ? undefined : profileActor(workspace.principal, await assigneeIn(channel, assignee)),
      needs,
      labels: fields && fieldLabels(fields),
      noSync: true,
    })
    return { ok: true, id: task.id }
  },
})
