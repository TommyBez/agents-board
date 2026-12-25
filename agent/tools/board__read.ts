import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { channelSchema, cursorSchema, messageIdSchema } from '../../lib/inputs'
import { openWorkspace, readableChannelIn, seenMessage, seenTask, threadIn } from '../lib/workspace'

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
    const { turn, facts, dev } = workspace
    if (channel !== undefined) {
      const { path } = readableChannelIn(workspace, channel)
      const { threads, older } = await dev.threads({ channel: path, before, limit })
      return {
        channel: path,
        threads: threads.map(({ message, replies, last }) => ({
          ...seenMessage(message, facts),
          task: seenTask(message),
          replies,
          last: last ? seenMessage(last, facts) : null,
        })),
        older: older ?? null,
      }
    }
    const id = thread ?? turn.thread
    const first = after === undefined ? await threadIn(workspace, id, { limit: 1 }) : null
    const { message: root, replies } = await threadIn(workspace, id, { after: after ?? first?.message.id, limit })
    const messages = first ? [root, ...replies] : replies
    return {
      channel: root.channel,
      thread: root.id,
      task: seenTask(root),
      messages: messages.filter((message) => !message.deleted).map((message) => seenMessage(message, facts)),
    }
  },
})
