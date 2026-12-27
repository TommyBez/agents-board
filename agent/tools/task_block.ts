import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { askQuestion } from '../lib/claims'
import { admittedTurn } from '../lib/session'
import { NOT_YOURS, taskAnswer } from '../lib/task-tools'

export default defineTool({
  description: [
    'Ferma il task di questo thread con una sola domanda, pubblicata nel thread con la menzione di chi ti ha dato il lavoro.',
    'La risposta di chiunque possa darti lavoro lo riprende.',
    'Poi chiudi il turno con board__no_reply: la domanda è già nel thread.',
  ].join(' '),
  label: { start: () => 'Fa una domanda' },
  inputSchema: z.object({ question: taskAnswer.describe('La domanda per chi ti ha dato il lavoro.') }),
  async execute({ question }, ctx) {
    return (await askQuestion(admittedTurn(ctx.session.auth.current), question)) ? { ok: true } : NOT_YOURS
  },
})
