import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { APP_URL } from '../../lib/app-url'
import { databaseFailure } from '../../lib/db/failure'
import { createPublication, publicationReviewPath } from '../../lib/dev-agent/publications'
import { BASE_BRANCH, WORKDIR } from '../../lib/dev-agent/repository'
import { readChange } from '../lib/changes'
import { database } from '../lib/db'
import { LIMITS, describeFiles } from '../lib/publish-policy'
import { admittedTurn } from '../lib/session'

const savePublication = async (input: Parameters<typeof createPublication>[1]) => {
  try {
    return await createPublication(await database(), input)
  } catch (error) {
    throw databaseFailure(error)
  }
}

export default defineTool({
  description: [
    `Prepara la pubblicazione delle modifiche fatte in ${WORKDIR}/ (rispetto a origin/${BASE_BRANCH}): le copia dalla sandbox in una pubblicazione`,
    'sul server, con il titolo e il corpo della pull request. Restituisce publication, file e il link review in cui l’amministratore legge il diff.',
    'Passa publication a publish_pull_request. Se cambi ancora i file, preparala di nuovo.',
  ].join(' '),
  label: { start: () => 'Prepara la pull request' },
  inputSchema: z.object({
    title: z.string().trim().min(1).max(LIMITS.title).describe('Titolo della pull request: specifico.'),
    body: z
      .string()
      .max(LIMITS.body)
      .describe(
        'Corpo della pull request: perché, approccio, verifiche eseguite con il loro esito e, per un errore, lo stesso comando prima e dopo la correzione.'
      ),
  }),
  async execute({ title, body }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const change = await readChange(await ctx.getSandbox())
    const publication = await savePublication({ threadId: thread, title, body, ...change })
    return {
      publication: publication.id,
      base: change.base,
      files: describeFiles(change.files),
      review: `${APP_URL}${publicationReviewPath(publication.id)}`,
    }
  },
})
