import { defineSandbox } from 'eve/sandbox'
import { VercelSandbox } from 'eve/sandbox/vercel'
import { baseNetworkPolicy } from './lib/network'

export const environment = VercelSandbox.environment({})

export default defineSandbox(() =>
  environment.open({
    networkPolicy: baseNetworkPolicy,
    resources: { vcpus: 4 },
  }),
)
