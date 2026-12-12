import { defineTool } from 'eve/tools'
import { always } from 'eve/tools/approval'
import { z } from 'zod'
import { APP_URL } from '../../lib/app-url'
import { getPublication, markPublished, publicationFiles, publicationReviewPath } from '../../lib/dev-agent/publications'
import { BASE_BRANCH, REPOSITORY_SLUG, publicationBranch } from '../../lib/dev-agent/repository'
import { adminFacts } from '../lib/admin'
import { devClient } from '../lib/board'
import { requireDatabase } from '../lib/db'
import { publishDraftPullRequest } from '../lib/github'
import { admittedTurn, isAdminCaller } from '../lib/session'
import { mayPublishFrom } from '../lib/work'

export default defineTool({
  description: [
    `Pubblica su ${REPOSITORY_SLUG} la pubblicazione preparata da prepare_pull_request: un commit su un nuovo branch ${publicationBranch('<publication>')} e una pull request in bozza verso ${BASE_BRANCH}.`,
    "Chiede l'approvazione dell'amministratore nel thread. Pubblica i file salvati nella pubblicazione, non quelli della sandbox.",
  ].join(' '),
  inputSchema: z.object({ publication: z.string().uuid().describe('La publication restituita da prepare_pull_request.') }),
  approval: {
    request: always(),
    prompt: ({ input: { publication } }) =>
      [
        `Pubblico su GitHub ${REPOSITORY_SLUG}, branch \`${publicationBranch(publication)}\`, una pull request in bozza verso ${BASE_BRANCH}.`,
        `Leggi il diff, il titolo e il corpo prima di rispondere: ${APP_URL}${publicationReviewPath(publication)}`,
      ].join('\n'),
    // Only the administrator answers, either way, for a call they asked for themselves.
    response: async ({ request, response }) => {
      const sameCaller = request.principal?.principalId === response.principal.principalId
      return isAdminCaller(response.principal, await adminFacts()) && sameCaller
        ? { status: 'allowed' }
        : { status: 'rejected', reason: "Solo l'amministratore può rispondere." }
    },
  },
  async execute({ publication: id }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const db = await requireDatabase()
    const publication = await getPublication(db, id)
    if (!publication || publication.threadId !== thread) return { ok: false, error: 'Pubblicazione non trovata in questo thread.' }
    if (publication.status !== 'pending') {
      return { ok: false, error: `La pubblicazione è ${publication.status === 'published' ? 'già pubblicata' : 'decaduta'}: preparane una nuova.` }
    }
    const { message: root } = await (await devClient()).thread(thread, { limit: 1 })
    if (!mayPublishFrom(root, await adminFacts())) return { ok: false, error: 'Il task non è più di Dev (annullato o riassegnato): non pubblico.' }
    const published = await publishDraftPullRequest({ ...publication, files: await publicationFiles(db, id) })
    await markPublished(db, id, published.url)
    return { ok: true, ...published }
  },
})
