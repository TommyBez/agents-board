import { defineSandbox } from 'eve/sandbox'
import { VercelSandbox } from 'eve/sandbox/vercel'
import { baseNetworkPolicy } from './lib/network'

// eve's default image (vcr.vercel.com/vercel/eve/base), which every team can pull. The eve-git image
// answers 404 to this team's registry (the repository vercel/eve/git isn't available to it), and Dev
// doesn't need gh: the sandbox only runs git, with a read-only token the firewall adds for
// tools/sync_repository.ts, and publishing goes through the agent server (tools/publish_pull_request.ts).
export const environment = VercelSandbox.environment({})

export default defineSandbox(() =>
  environment.open({
    networkPolicy: baseNetworkPolicy,
    resources: { vcpus: 4 },
  }),
)
