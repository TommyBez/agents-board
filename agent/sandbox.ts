import { defineSandbox } from 'eve/sandbox'
import { VERCEL_EVE_GIT_SANDBOX_IMAGE, VercelSandbox } from 'eve/sandbox/vercel'

import { baseNetworkPolicy } from './lib/network'

export const environment = VercelSandbox.environment({ image: VERCEL_EVE_GIT_SANDBOX_IMAGE })

export default defineSandbox(
  async () =>
    await environment.open({
      networkPolicy: baseNetworkPolicy,
      resources: { vcpus: 4 },
    })
)
