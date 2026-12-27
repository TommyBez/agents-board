import git from 'eve/extensions/git'

import { GITHUB_CONNECTOR, REPOSITORY_SLUG } from '../../lib/dev-agent/repository'
import { brokerGitHubLease } from '../lib/network'

export default git({
  github: {
    connector: GITHUB_CONNECTOR,
    broker: brokerGitHubLease,
    principalType: 'app',
    authorize: ({ repository }) => repository === REPOSITORY_SLUG,
  },
})
