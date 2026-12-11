import { defineSandbox } from 'eve/sandbox'
import { VERCEL_EVE_GIT_SANDBOX_IMAGE, VercelSandbox } from 'eve/sandbox/vercel'
import { baseNetworkPolicy, usesDefaultImage } from './lib/network'

// eve's default image plus the GitHub CLI, with no `prepare` step. DEV_AGENT_SANDBOX_IMAGE=default
// falls back to eve's default image for teams where the eve-git image isn't available (the sandbox
// API answers 404 "Image not found"); gh is then downloaded at first use.
export const environment = VercelSandbox.environment(usesDefaultImage ? {} : { image: VERCEL_EVE_GIT_SANDBOX_IMAGE })

export default defineSandbox(() =>
  environment.open({
    networkPolicy: baseNetworkPolicy,
    resources: { vcpus: 4 },
  }),
)
