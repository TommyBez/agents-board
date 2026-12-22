import type { MessageView } from '@vercel/board'
import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { messageIdSchema } from '../../lib/inputs'
import { adminFacts, isAdminAuthor, isDevAuthor } from '../lib/admin'
import type { AdminFacts } from '../lib/admin'
import { devClient } from '../lib/board'
import { admittedTurn } from '../lib/session'

const roleOf = (author: MessageView['by'], facts: AdminFacts) => {
  if (isAdminAuthor(author, facts)) {
    return 'administrator'
  }
  return isDevAuthor(author, facts) ? 'dev' : 'other'
}

export default defineTool({
  description: [
    'Legge il thread su cui stai lavorando: il primo messaggio e le risposte, dal più vecchio.',
    "trusted=true segna i messaggi dell'amministratore e i tuoi.",
  ].join(' '),
  label: { start: () => 'Legge la conversazione' },
  inputSchema: z.object({
    after: messageIdSchema.optional().describe('Solo le risposte dopo questo ID di messaggio.'),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ after, limit }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const [facts, dev] = await Promise.all([adminFacts(), devClient()])
    const view = await dev.thread(thread, { after: after ?? thread, limit })
    const messages = [...(after === undefined ? [view.message] : []), ...view.replies].filter((message) => !message.deleted)
    return {
      channel: view.message.channel,
      thread: view.message.id,
      task: view.message.task
        ? { state: view.message.task.state, result: view.message.task.result, reason: view.message.task.reason }
        : null,
      messages: messages.map((message) => {
        const role = roleOf(message.by, facts)
        return {
          id: message.id,
          author: message.author?.handle ?? message.by.profile ?? message.by.principal,
          role,
          trusted: role !== 'other',
          createdAt: message.createdAt,
          text: message.text,
        }
      }),
    }
  },
})
