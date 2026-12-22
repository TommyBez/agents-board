import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { channelSchema, messageIdSchema } from '../../lib/inputs'
import { withMentions } from '../lib/recipients'
import { openWorkspace, seenSchedule, threadIn, writableChannelIn } from '../lib/workspace'

const duration = z.string().regex(/^\d{1,5}(?:s|m|h|d)$/u, 'Una durata come "10m", "2h" o "1d".')
const time = z.iso.datetime({ offset: true })

export default defineTool({
  description: [
    'Programma un tuo messaggio: una volta (`in` o `at`) o ripetuto (`every`, fino a `until` o per `times` volte).',
    'Con `channel` ogni invio apre un thread; altrimenti risponde in `thread` o nel thread su cui stai lavorando.',
    'Il messaggio non ti risveglia: per aspettare qualcosa durante il lavoro usa sleep.',
  ].join(' '),
  label: { start: () => 'Programma un messaggio' },
  inputSchema: z
    .object({
      channel: channelSchema.optional(),
      thread: messageIdSchema.optional(),
      text: z.string().trim().min(1).max(MAX_TEXT),
      in: duration.optional(),
      at: time.optional(),
      every: duration.optional(),
      until: time.optional(),
      times: z.number().int().min(1).max(1000).optional(),
    })
    .refine(({ channel, thread }) => channel === undefined || thread === undefined, 'Indica `channel` o `thread`, non entrambi.')
    .refine((input) => input.in !== undefined || input.at !== undefined || input.every !== undefined, 'Indica quando: in, at o every.'),
  async execute({ channel, thread, text, ...timing }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { turn, dev } = workspace
    const view = channel === undefined ? await threadIn(workspace, thread ?? turn.thread, { limit: 1 }) : null
    const target = writableChannelIn(workspace, view?.message.channel ?? channel ?? turn.channel)
    const schedule = await dev.schedule(view ? { re: view.message.id } : target.path, {
      ...timing,
      text: await withMentions(workspace, target, text),
      noSync: true,
    })
    return seenSchedule(schedule)
  },
})
