import { installCodeTooling } from 'eve/extensions/code/sandbox'
import { defineSandbox } from 'eve/sandbox'
import { VercelSandbox } from 'eve/sandbox/vercel'

import { baseNetworkPolicy } from './lib/network'

export const environment = VercelSandbox.environment({
  prepare: async (sandbox) => {
    await installCodeTooling(sandbox)
  },
})

export default defineSandbox(
  async () =>
    await environment.open({
      networkPolicy: baseNetworkPolicy,
      resources: { vcpus: 4 },
    })
)
