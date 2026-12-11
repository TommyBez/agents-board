import { executeGitHubShell } from 'eve/extensions/git/sandbox'
import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { BASE_BRANCH, GITHUB_CONNECTOR, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'
import { brokerGitHubLease } from '../lib/network'
import { requireAdminThread } from '../lib/tool-guard'

// The sandbox's only authenticated GitHub access: one fixed, read-only git command on one repository,
// run through eve's Connect-brokered GitHub shell. The token (contents:read) is set by the sandbox
// firewall on that command's requests and never enters the sandbox, so the repository can be private.
export default defineTool({
  description: `Clona ${REPOSITORY_SLUG} in ${WORKDIR}/ oppure, se ${WORKDIR}/ esiste già, aggiorna origin/${BASE_BRANCH}. Usalo al posto di git clone e git fetch: nella sandbox git non ha credenziali.`,
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    await requireAdminThread(ctx.session.auth.current)
    const sandbox = await ctx.getSandbox()
    const cloned = (await sandbox.readTextFile({ path: `${WORKDIR}/.git/HEAD` })) !== null
    const result = await executeGitHubShell(
      {
        command: cloned ? `git -C ${WORKDIR} fetch origin ${BASE_BRANCH}` : `git clone https://github.com/${REPOSITORY_SLUG}.git ${WORKDIR}`,
        description: cloned ? `Aggiorna origin/${BASE_BRANCH}` : `Clona ${REPOSITORY_SLUG}`,
        repository: REPOSITORY_SLUG,
      },
      // The thread has already been checked and the model cannot choose the command or repository.
      { connector: GITHUB_CONNECTOR, principalType: 'app', permissions: ['contents:read'], broker: brokerGitHubLease, authorize: () => true },
      { context: ctx, auth: ctx.session.auth.current, getSandbox: () => ctx.getSandbox(), sessionId: ctx.session.id, abortSignal: ctx.abortSignal },
    )
    return { ok: result.exitCode === 0, action: cloned ? 'fetch' : 'clone', output: (result.stderr || result.stdout).slice(-2000) }
  },
})
