import git from 'eve/extensions/git'
import { adminFacts } from '../lib/facts'
import { checkGitHubCommand } from '../lib/github-policy'
import { isAdminCaller } from '../lib/identity'
import { brokerGitHubLease } from '../lib/network'

// GitHub through Vercel Connect: a GitHub App installation token scoped to the one repository the
// command declares, with contents + pull requests only. Create the connector with
// `vercel connect create github --name bacheca-dev` (see the report's setup steps).
export default git({
  github: {
    connector: process.env.DEV_AGENT_GITHUB_CONNECTOR?.trim() || 'github/bacheca-dev',
    broker: brokerGitHubLease,
    principalType: 'app',
    permissions: ['contents:write', 'pull_requests:write'],
    // The only access check on the shared token: the administrator's turn, and a command the
    // repository policy allows (dev-agent/* branches, draft PRs into main, no force, no merges).
    authorize: async ({ argv, auth, repository }) => {
      if (!isAdminCaller(auth, await adminFacts())) return false
      const verdict = checkGitHubCommand({ argv, repository })
      if (!verdict.ok) console.warn('[dev-agent] GitHub command refused:', verdict.reason)
      return verdict.ok
    },
  },
})
