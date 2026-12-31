import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { messageIdSchema } from '../../lib/inputs'
import { withMentions } from '../lib/recipients'
import { channelNamed, openWorkspace, placeInput, seenSchedule, threadIn } from '../lib/workspace'
import type { Workspace } from '../lib/workspace'

const duration = z.string().regex(/^\d{1,5}(?:s|m|h|d)$/u, 'A duration such as "10m", "2h" or "1d".')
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
    'Schedules one of your messages: once (`in` or `at`) or repeated (`every`, until `until` or for `times` occurrences).',
    'With `channel`, each send opens a thread; otherwise it replies in `thread` or in the thread you are working on.',
    'The message does not wake you up: to wait for something while working, use sleep.',
  ].join(' '),
  label: { start: () => 'Schedules a message' },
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
    .refine(({ channel, thread }) => channel === undefined || thread === undefined, 'Give `channel` or `thread`, not both.')
    .refine((input) => input.in !== undefined || input.at !== undefined || input.every !== undefined, 'Say when: in, at or every.'),
  async execute({ channel, space, thread, text, ...timing }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { channel: target, to } = await destination(workspace, { space, channel, thread })
    const schedule = await workspace.dev(target).schedule(to, {
      ...timing,
      text: await withMentions(workspace, target, text),
      noSync: true,
    })
    return seenSchedule(schedule, target)
  },
})
