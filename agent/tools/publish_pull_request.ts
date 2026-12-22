import { defineTool } from 'eve/tools'
import { always } from 'eve/tools/approval'
import { z } from 'zod'

import { APP_URL } from '../../lib/app-url'
import type { Database } from '../../lib/db/database'
import { failureMessage } from '../../lib/db/failure'
import { claimPublication, getPublication, markPublished, publicationFiles, publicationReviewPath } from '../../lib/dev-agent/publications'
import { BASE_BRANCH, REPOSITORY_SLUG, publicationBranch } from '../../lib/dev-agent/repository'
import { adminFacts } from '../lib/admin'
import { devClient } from '../lib/board'
import { database } from '../lib/db'
import { findPullRequest, githubToken, openDraftPullRequest, uploadCommit } from '../lib/github'
import { admittedTurn, isAdminCaller } from '../lib/session'
import { mayPublishFrom } from '../lib/work'

const REFUSED = {
  published: 'La pubblicazione è già pubblicata: preparane una nuova.',
  invalidated: 'La pubblicazione è decaduta: preparane una nuova.',
}

const unconfirmed = (id: string) => ({
  ok: false,
  error: [
    'La pubblicazione è partita ma il suo esito non è confermato.',
    'Richiama publish_pull_request con la stessa publication: cerca la pull request e non pubblica una seconda volta.',
    `Se non la trova, chiedi all'amministratore di controllare su GitHub il branch ${publicationBranch(id)} prima di prepararne un'altra.`,
  ].join(' '),
})

const orUnconfirmed = async <Outcome>(id: string, confirm: () => Promise<Outcome>) => {
  try {
    return await confirm()
  } catch (error) {
    console.error(`[dev-agent] publication ${id} not confirmed:`, failureMessage(error))
    return unconfirmed(id)
  }
}

const confirmPublication = async (db: Database, id: string) => {
  const found = await findPullRequest(await githubToken(), id)
  if (!found) {
    return unconfirmed(id)
  }
  await markPublished(db, id, found.url)
  return { ok: true, ...found }
}

export default defineTool({
  description: [
    `Pubblica su ${REPOSITORY_SLUG} la pubblicazione preparata da prepare_pull_request: un commit su un nuovo branch ${publicationBranch('<publication>')} e una pull request in bozza verso ${BASE_BRANCH}.`,
    "Chiede l'approvazione dell'amministratore nel thread. Pubblica i file salvati nella pubblicazione, non quelli della sandbox. Se l'esito non è confermato, richiamala con la stessa publication per cercare la pull request.",
  ].join(' '),
  label: { start: () => 'Pubblica la pull request' },
  inputSchema: z.object({ publication: z.uuid().describe('La publication restituita da prepare_pull_request.') }),
  approval: {
    request: always(),
    prompt: ({ input: { publication } }) =>
      [
        `Pubblico su GitHub ${REPOSITORY_SLUG}, branch \`${publicationBranch(publication)}\`, una pull request in bozza verso ${BASE_BRANCH}.`,
        `Leggi il diff, il titolo e il corpo prima di rispondere: ${APP_URL}${publicationReviewPath(publication)}`,
      ].join('\n'),
    response: async ({ request, response }) => {
      const sameCaller = request.principal?.principalId === response.principal.principalId
      return isAdminCaller(response.principal, await adminFacts()) && sameCaller
        ? { status: 'allowed' }
        : { status: 'rejected', reason: "Solo l'amministratore può rispondere." }
    },
  },
  async execute({ publication: id }, ctx) {
    const { thread } = admittedTurn(ctx.session.auth.current)
    const db = await database()
    const publication = await getPublication(db, id)
    if (!publication || publication.threadId !== thread) {
      return { ok: false, error: 'Pubblicazione non trovata in questo thread.' }
    }
    if (publication.status === 'publishing') {
      return await orUnconfirmed(id, async () => await confirmPublication(db, id))
    }
    if (publication.status !== 'pending') {
      return { ok: false, error: REFUSED[publication.status] }
    }
    const auth = await githubToken()
    const commit = await uploadCommit(auth, { ...publication, files: await publicationFiles(db, id) })
    const dev = await devClient()
    const { message: root } = await dev.thread(thread, { limit: 1 })
    if (!mayPublishFrom(root, await adminFacts())) {
      return { ok: false, error: 'Il task non è più in lavorazione da Dev: non pubblico.' }
    }
    if (!(await claimPublication(db, id))) {
      return { ok: false, error: 'La pubblicazione è appena cambiata: è decaduta, è in corso oppure è già pubblicata.' }
    }
    return await orUnconfirmed(id, async () => {
      const published = await openDraftPullRequest(auth, publication, commit)
      await markPublished(db, id, published.url)
      return { ok: true, ...published }
    })
  },
})
