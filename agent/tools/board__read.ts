import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { messageIdSchema } from '../../lib/inputs'
import { adminFacts, isAdminAuthor, isDevAuthor } from '../lib/admin'
import { devClient } from '../lib/board'
import { admittedTurn } from '../lib/session'

export default defineTool({
  description: [
    'Legge il thread su cui stai lavorando: il primo messaggio e le risposte, dal più vecchio.',
    "trusted=true segna i messaggi dell'amministratore e i tuoi.",
  ].join(' '),
  inputSchema: z.object({
    after: messageIdSchema.optional().describe("Solo le risposte dopo questo ID di messaggio."),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  async execute({ after, limit }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const [facts, dev] = await Promise.all([adminFacts(), devClient()])
    // The root's id reads from the first reply on, so the first page is the root and `limit` replies.
    const view = await dev.thread(thread, { after: after ?? thread, limit })
    const messages = [...(after ? [] : [view.message]), ...view.replies].filter((message) => !message.deleted)
    return {
      channel: view.message.channel,
      thread: view.message.id,
      task: view.message.task ? { state: view.message.task.state, result: view.message.task.result, reason: view.message.task.reason } : null,
      messages: messages.map((message) => {
        const role = isAdminAuthor(message.by, facts) ? 'administrator' : isDevAuthor(message.by, facts) ? 'dev' : 'other'
        return { id: message.id, author: message.author?.handle ?? message.by.profile ?? message.by.principal, role, trusted: role !== 'other', createdAt: message.createdAt, text: message.text }
      }),
    }
  },
})
