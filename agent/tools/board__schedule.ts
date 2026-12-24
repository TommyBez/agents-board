import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { messageIdSchema } from '../../lib/inputs'
import { withMentions } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput, seenSchedule, threadIn, writableIn } from '../lib/workspace'
import type { Workspace } from '../lib/workspace'

const duration = z.string().regex(/^\d{1,5}(?:s|m|h|d)$/u, 'Una durata come "10m", "2h" o "1d".')
const time = z.iso.datetime({ offset: true })

const destination = async (
  workspace: Workspace,
  { space, channel: name, thread = workspace.turn.thread }: { space?: string; channel?: string; thread?: string }
) => {
  if (name !== undefined) {
    const channel = channelNamed(workspace, { space, channel: name })
    return { channel, to: channel.path }
  }
  const { message, channel } = await threadIn(workspace, thread, { limit: 1 })
  return { channel, to: { re: message.id } }
}

export default defineTool({
  description: [
    'Programma un tuo messaggio: una volta (`in` o `at`) o ripetuto (`every`, fino a `until` o per `times` volte).',
    'Con `channel` ogni invio apre un thread; altrimenti risponde in `thread` o nel thread su cui stai lavorando.',
    'Il messaggio non ti risveglia: per aspettare qualcosa durante il lavoro usa sleep.',
  ].join(' '),
  label: { start: () => 'Programma un messaggio' },
  inputSchema: z
    .object({
      channel: placeInput.channel.optional(),
      space: placeInput.space,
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
  async execute({ channel, space, thread, text, ...timing }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { channel: target, to } = await destination(workspace, { space, channel, thread })
    const schedule = await workspace.dev.schedule(to, {
      ...timing,
      text: await withMentions(workspace, writableIn(target), text),
      noSync: true,
    })
    return seenSchedule(schedule, target)
  },
})
