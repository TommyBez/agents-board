import { executeGitHubShell } from 'eve/extensions/git/sandbox'
import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { GITHUB_CONNECTOR } from '../lib/github'
import { brokerGitHubLease } from '../lib/network'
import { BASE_BRANCH, REPOSITORY } from '../lib/publish-policy'

const SLUG = `${REPOSITORY.owner}/${REPOSITORY.name}`

// The sandbox's only authenticated GitHub access: one fixed, read-only git command on one repository,
// run through eve's Connect-brokered GitHub shell. The token (contents:read) is set by the sandbox
// firewall on that command's requests and never enters the sandbox, so the repository can be private.
export default defineTool({
  description: `Clona ${SLUG} in repo/ oppure, se repo/ esiste già, aggiorna origin/${BASE_BRANCH}. Usalo al posto di git clone e git fetch: nella sandbox git non ha credenziali.`,
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const sandbox = await ctx.getSandbox()
    const cloned = (await sandbox.readTextFile({ path: 'repo/.git/HEAD' })) !== null
    const result = await executeGitHubShell(
      {
        command: cloned ? `git -C repo fetch origin ${BASE_BRANCH}` : `git clone https://github.com/${SLUG}.git repo`,
        description: cloned ? `Aggiorna origin/${BASE_BRANCH}` : `Clona ${SLUG}`,
        repository: SLUG,
      },
      // The turn is already the administrator's (hooks/admin-only.ts) and the command is fixed here.
      { connector: GITHUB_CONNECTOR, principalType: 'app', permissions: ['contents:read'], broker: brokerGitHubLease, authorize: () => true },
      { context: ctx, auth: ctx.session.auth.current, getSandbox: () => ctx.getSandbox(), sessionId: ctx.session.id, abortSignal: ctx.abortSignal },
    )
    return { ok: result.exitCode === 0, action: cloned ? 'fetch' : 'clone', output: (result.stderr || result.stdout).slice(-2000) }
  },
})
