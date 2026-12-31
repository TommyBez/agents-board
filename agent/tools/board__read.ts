import type { MessageView, ThreadView } from '@vercel/board'
import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { cursorSchema, messageIdSchema } from '../../lib/inputs'
import type { DevChannel } from '../lib/standing'
import { channelNamed, openWorkspace, placeInput, placeOf, rolesIn, seenMessage, seenTask, threadIn } from '../lib/workspace'
import type { Workspace } from '../lib/workspace'

const seenWithRole = async (workspace: Workspace, channel: DevChannel) => {
  const roleOf = await rolesIn(workspace, channel)
  return (message: MessageView) => ({ ...seenMessage(message), role: roleOf(message) })
}

const seenThread = async (
  view: Pick<ThreadView, 'message' | 'replies'> & { channel: DevChannel },
  workspace: Workspace,
  isFirstPage: boolean
) => {
  const seen = await seenWithRole(workspace, view.channel)
  return {
    ...placeOf(view.channel),
    thread: view.message.id,
    task: seenTask(view.message),
    messages: [...(isFirstPage ? [view.message] : []), ...view.replies].filter((message) => !message.deleted).map(seen),
  }
}

const rootIdOf = async (workspace: Workspace, id: string): Promise<string> => {
  const { message } = await threadIn(workspace, id, { limit: 1 })
  return message.id
}

const recentThreads = async (workspace: Workspace, channel: DevChannel, page: { before?: string; limit: number }) => {
  const [{ threads, older }, seen] = await Promise.all([
    workspace.dev(channel).threads({ channel: channel.path, ...page }),
    seenWithRole(workspace, channel),
  ])
  return {
    ...placeOf(channel),
    threads: threads.map(({ message, replies, last }) => ({
      ...seen(message),
      task: seenTask(message),
      replies,
      last: last ? seen(last) : null,
    })),
    older: older ?? null,
  }
}

export default defineTool({
  description: [
    'Reads T-Board. Without parameters it reads the thread you are working on, from the oldest message;',
    'with `thread`, another thread, from any ID of its messages; with `channel`, the latest threads of a channel.',
    'role says who can give you work in that space (gives_work) and which messages are yours (you).',
  ].join(' '),
  label: { start: () => 'Reads the conversation' },
  inputSchema: z.object({
    thread: messageIdSchema.optional(),
    channel: placeInput.channel.optional(),
    space: placeInput.space,
    after: messageIdSchema.optional().describe('In a thread, only the replies after this message ID.'),
    before: cursorSchema.optional().describe('In a channel, the `older` value of the previous read.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ thread, channel, space, after, before, limit }, ctx) {
    const workspace = await openWorkspace(ctx)
    if (channel !== undefined) {
      return await recentThreads(workspace, channelNamed(workspace, { space, channel }), { before, limit })
    }
    const id = thread ?? workspace.turn.thread
    const start = after ?? (await rootIdOf(workspace, id))
    return await seenThread(await threadIn(workspace, id, { after: start, limit }), workspace, after === undefined)
  },
})
