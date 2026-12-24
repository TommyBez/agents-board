import type { ThreadView } from '@vercel/board'
import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { cursorSchema, messageIdSchema } from '../../lib/inputs'
import type { AdminFacts } from '../lib/admin'
import { channelNamed, openWorkspace, placeInput, placeOf, seenMessage, seenTask, threadIn } from '../lib/workspace'
import type { DevChannel, Workspace } from '../lib/workspace'

const seenThread = (view: Pick<ThreadView, 'message' | 'replies'> & { channel: DevChannel }, facts: AdminFacts, isFirstPage: boolean) => ({
  ...placeOf(view.channel),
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

const recentThreads = async (workspace: Workspace, channel: DevChannel, page: { before?: string; limit: number }) => {
  const { threads, older } = await workspace.dev.threads({ channel: channel.path, ...page })
  return {
    ...placeOf(channel),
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
    channel: placeInput.channel.optional(),
    space: placeInput.space,
    after: messageIdSchema.optional().describe('In un thread, solo le risposte dopo questo ID di messaggio.'),
    before: cursorSchema.optional().describe('In un canale, il valore `older` della lettura precedente.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ thread, channel, space, after, before, limit }, ctx) {
    const workspace = await openWorkspace(ctx)
    if (channel !== undefined) {
      return await recentThreads(workspace, channelNamed(workspace, { space, channel }), { before, limit })
    }
    const id = thread ?? workspace.turn.thread
    const start = after ?? (await rootIdOf(workspace, id))
    return seenThread(await threadIn(workspace, id, { after: start, limit }), workspace.facts, after === undefined)
  },
})
