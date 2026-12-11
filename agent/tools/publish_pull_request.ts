import { defineTool } from 'eve/tools'
import { always } from 'eve/tools/approval'
import { z } from 'zod'
import { APP_URL } from '../../lib/app-url'
import { isDevActorId } from '../../lib/dev-agent/authority'
import { getPublication, markPublished, publicationFiles, publicationReviewPath } from '../../lib/dev-agent/publications'
import { requireDatabase } from '../lib/db'
import { adminFacts, boardClient } from '../lib/facts'
import { publishDraftPullRequest } from '../lib/github'
import { isAdminCaller } from '../lib/identity'
import { REPOSITORY, publicationBranch } from '../lib/publish-policy'
import { requireAdminThread } from '../lib/tool-guard'

/** When the thread's root is a task, it is still Dev's: reserved for it and claimed (not cancelled, not reassigned). */
async function stillDevTask(threadId: string): Promise<boolean> {
  const team = await boardClient()
  if (!team) return false
  const task = (await team.thread(threadId, { limit: 1 })).message.task
  return !task || (task.state === 'claimed' && isDevActorId(task.for))
}

// The one way Dev writes to GitHub: a snapshot prepare_pull_request stored, as the administrator read
// and approved it, to its own new dev-agent branch and a draft pull request into main (lib/github.ts).
export default defineTool({
  description: [
    `Pubblica su ${REPOSITORY.owner}/${REPOSITORY.name} la pubblicazione preparata da prepare_pull_request: un commit su un nuovo branch dev-agent/<publication> e una pull request in bozza verso main.`,
    "Chiede l'approvazione dell'amministratore nel thread. Pubblica i file salvati nella pubblicazione, non quelli della sandbox.",
  ].join(' '),
  inputSchema: z.object({ publication: z.string().uuid().describe('La publication restituita da prepare_pull_request.') }),
  approval: {
    request: always(),
    prompt: ({ input: { publication } }) =>
      [
        `Pubblico su GitHub ${REPOSITORY.owner}/${REPOSITORY.name}, branch \`${publicationBranch(publication)}\`, una pull request in bozza verso main.`,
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
    const { thread } = await requireAdminThread(ctx.session.auth.current)
    const db = await requireDatabase()
    const publication = await getPublication(db, id)
    if (!publication || publication.threadId !== thread) return { ok: false, error: 'Pubblicazione non trovata in questo thread.' }
    if (publication.status !== 'pending') {
      return { ok: false, error: `La pubblicazione è ${publication.status === 'published' ? 'già pubblicata' : 'decaduta'}: preparane una nuova.` }
    }
    if (!(await stillDevTask(thread))) return { ok: false, error: 'Il task non è più di Dev (annullato o riassegnato): non pubblico.' }
    const published = await publishDraftPullRequest({ ...publication, files: await publicationFiles(db, id) })
    await markPublished(db, id, published.url)
    return { ok: true, url: published.url, number: published.number, branch: published.branch }
  },
})
