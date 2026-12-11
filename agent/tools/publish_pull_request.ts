import { defineTool } from 'eve/tools'
import { always } from 'eve/tools/approval'
import { z } from 'zod'
import { readChange } from '../lib/changes'
import { publishDraftPullRequest } from '../lib/github'
import { LIMITS, REPOSITORY, describeFiles, isAgentBranch } from '../lib/publish-policy'
import { adminFacts } from '../lib/facts'
import { isAdminCaller } from '../lib/identity'
import { requireAdminThread } from '../lib/tool-guard'

const input = z.object({
  branch: z.string().refine(isAgentBranch, 'Il branch deve essere dev-agent/<id>.').describe('dev-agent/<id del task o del messaggio>'),
  title: z.string().trim().min(1).max(LIMITS.title),
  body: z.string().max(LIMITS.body).describe('Perché, approccio, verifiche eseguite con il loro esito.'),
  digest: z.string().regex(/^[0-9a-f]{16}$/).describe('Il digest restituito da prepare_pull_request.'),
  files: z.array(z.string()).min(1).max(LIMITS.files).describe('I file restituiti da prepare_pull_request, identici.'),
})

// The one way Dev writes to GitHub: the change it prepared, exactly as the administrator approved it
// in the thread, to a dev-agent branch and a draft pull request into main (lib/github.ts).
export default defineTool({
  description: [
    `Pubblica le modifiche preparate su ${REPOSITORY.owner}/${REPOSITORY.name}: un commit sul branch dev-agent/<id> e una pull request in bozza verso main.`,
    "Chiede l'approvazione dell'amministratore nel thread. Se i file sono cambiati dopo prepare_pull_request, rifiuta: preparali di nuovo.",
  ].join(' '),
  inputSchema: input,
  approval: {
    request: always(),
    prompt: ({ input: { branch, title, digest, files } }) =>
      [
        `Pubblico su GitHub ${REPOSITORY.owner}/${REPOSITORY.name}, branch \`${branch}\`, pull request in bozza verso main: "${title}".`,
        `File (${files.length}), digest \`${digest}\`:`,
        ...files.slice(0, 40).map((file) => `- ${file}`),
        ...(files.length > 40 ? [`- … e altri ${files.length - 40}`] : []),
      ].join('\n'),
    // Only the administrator answers, for a call they asked for themselves.
    response: async ({ request, response }) => {
      if (response.decision === 'deny') return { status: 'allowed' }
      const facts = await adminFacts()
      const sameCaller = request.principal?.principalId === response.principal.principalId
      return isAdminCaller(response.principal, facts) && sameCaller ? { status: 'allowed' } : { status: 'rejected', reason: "Solo l'amministratore può approvare." }
    },
  },
  async execute({ branch, title, body, digest, files }, ctx) {
    await requireAdminThread(ctx.session.auth.current)
    const change = await readChange(await ctx.getSandbox())
    const described = describeFiles(change.files)
    if (change.digest !== digest || described.length !== files.length || described.some((file, i) => file !== files[i])) {
      return { ok: false, error: 'Le modifiche non sono quelle approvate: esegui di nuovo prepare_pull_request e chiedi una nuova approvazione.' }
    }
    const published = await publishDraftPullRequest({ base: change.base, branch, title, body, files: change.files })
    return { ok: true, url: published.url, number: published.number, commit: published.commit, created: published.created }
  },
})
