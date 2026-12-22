import type { ThreadView } from '@vercel/board'
import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelSchema, cursorSchema, messageIdSchema } from '../../lib/inputs'
import type { AdminFacts } from '../lib/admin'
import { openWorkspace, readableChannelIn, seenMessage, seenTask, threadIn } from '../lib/workspace'
import type { Workspace } from '../lib/workspace'

const seenThread = (view: Pick<ThreadView, 'message' | 'replies'>, facts: AdminFacts, isFirstPage: boolean) => ({
  channel: view.message.channel,
  thread: view.message.id,
  task: seenTask(view.message),
  messages: [...(isFirstPage ? [view.message] : []), ...view.replies]
    .filter((message) => !message.deleted)
    .map((message) => seenMessage(message, facts)),
})

const rootIdOf = async (workspace: Workspace, id: string): Promise<string> => {
  const { message } = await threadIn(workspace, id, { limit: 1 })
  return message.id
}

const recentThreads = async (workspace: Workspace, path: string, page: { before?: string; limit: number }) => {
  const channel = readableChannelIn(workspace, path)
  const { threads, older } = await workspace.dev.threads({ channel: channel.path, ...page })
  return {
    channel: channel.path,
    threads: threads.map(({ message, replies, last }) => ({
      ...seenMessage(message, workspace.facts),
      task: seenTask(message),
      replies,
      last: last ? seenMessage(last, workspace.facts) : null,
    })),
    older: older ?? null,
  }
}

export default defineTool({
  description: [
    'Legge T-Board. Senza parametri legge il thread su cui stai lavorando, dal messaggio più vecchio;',
    'con `thread` un altro thread, da un ID qualsiasi dei suoi messaggi; con `channel` gli ultimi thread di un canale.',
    "Leggi ciò che può leggere l'amministratore, spazi dei clienti compresi.",
    "trusted=true segna i messaggi dell'amministratore e i tuoi.",
  ].join(' '),
  label: { start: () => 'Legge la conversazione' },
  inputSchema: z.object({
    thread: messageIdSchema.optional(),
    channel: channelSchema.optional().describe('Il nome del canale, senza #.'),
    after: messageIdSchema.optional().describe('In un thread, solo le risposte dopo questo ID di messaggio.'),
    before: cursorSchema.optional().describe('In un canale, il valore `older` della lettura precedente.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ thread, channel, after, before, limit }, ctx) {
    const workspace = await openWorkspace(ctx)
    if (channel !== undefined) {
      return await recentThreads(workspace, channel, { before, limit })
    }
    const id = thread ?? workspace.turn.thread
    const start = after ?? (await rootIdOf(workspace, id))
    return seenThread(await threadIn(workspace, id, { after: start, limit }), workspace.facts, after === undefined)
  },
})
