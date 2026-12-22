import git from 'eve/extensions/git'

import { GITHUB_CONNECTOR, REPOSITORY_SLUG } from '../../lib/dev-agent/repository'
import { adminFacts } from '../lib/admin'
import { brokerGitHubLease } from '../lib/network'
import { isAdminCaller } from '../lib/session'

export default git({
  github: {
    connector: GITHUB_CONNECTOR,
    broker: brokerGitHubLease,
    principalType: 'app',
    authorize: async ({ auth, repository }) => repository === REPOSITORY_SLUG && isAdminCaller(auth, await adminFacts()),
  },
})
