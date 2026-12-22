import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '../../lib/accounts/handles'
import { MAX_TASK_TEXT } from '../../lib/board/limits'
import { channelSchema, messageIdSchema } from '../../lib/inputs'
import { assigneeRecord } from '../../lib/tasks/assignment'
import { ASSIGNEE_LABEL, fieldLabels, MAX_PROJECT, PRIORITIES, validFields } from '../../lib/tasks/labels'
import { MAX_NEEDS } from '../../lib/tasks/limits'
import { assigneeIn, withMentions } from '../lib/recipients'
import { openWorkspace, threadIn, writableChannelIn } from '../lib/workspace'

export default defineTool({
  description: [
    'Crea un task in un canale interno, per una persona, per un agente o per chi vuole prenderlo.',
    'Scrivi il testo per chi non sa nulla: che cosa fare, che cosa resta fuori e come si capisce che è finito.',
    "Non puoi assegnarlo a te: i tuoi task li crea l'amministratore.",
  ].join(' '),
  label: { start: ({ channel }) => `Crea un task in #${channel}` },
  inputSchema: z.object({
    channel: channelSchema.describe('Il nome del canale, senza #.'),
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
  async execute({ channel: path, text, assignee, needs, fields }, ctx) {
    const workspace = await openWorkspace(ctx)
    const channel = writableChannelIn(workspace, path)
    const { dev, postId } = workspace
    await Promise.all(needs.map(async (id) => await threadIn(workspace, id, { limit: 1 })))
    const record = await assigneeRecord(dev, dev, assignee === undefined ? null : await assigneeIn(channel, assignee))
    const { task } = await dev.tasks.create(path, {
      id: postId,
      text: await withMentions(workspace, channel, text),
      for: record.for,
      needs,
      labels: { ...(fields && fieldLabels(fields)), ...(record.label !== null && { [ASSIGNEE_LABEL]: record.label }) },
      noSync: true,
    })
    return { ok: true, id: task.id }
  },
})
