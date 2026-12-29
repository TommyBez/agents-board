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
    'Crea un task in un canale, per una persona, per un agente o per chi vuole prenderlo.',
    'Scrivi il testo per chi non sa nulla: che cosa fare, che cosa resta fuori e come si capisce che è finito.',
    'Non puoi assegnarlo a te: i tuoi task li crea chi può darti lavoro.',
  ].join(' '),
  label: { start: ({ channel }) => `Crea un task in #${channel}` },
  inputSchema: z.object({
    ...placeInput,
    text: z.string().trim().min(1).max(MAX_TASK_TEXT),
    assignee: z.string().min(1).max(MAX_HANDLE_INPUT).optional().describe('Il nome da board__actors. Senza, il task è libero.'),
    needs: z.array(messageIdSchema).max(MAX_NEEDS).default([]).describe('Gli ID dei task dello stesso canale da finire prima.'),
    fields: z
      .object({
        project: z.string().trim().max(MAX_PROJECT).default(''),
        priority: z.enum(PRIORITIES).default('normal'),
        due: z.string().max(10).default('').describe('La scadenza, come AAAA-MM-GG.'),
      })
      .refine(validFields, 'Progetto, priorità o scadenza non validi.')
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
