// The sandbox's network policy, and the broker that adds GitHub credential rules for one command.
// The GitHub token never enters the sandbox: the firewall swaps a placeholder for it on matching
// requests to the declared repository, and only while a brokered command runs.
import type { GitHubLeaseBroker } from 'eve/extensions/git'
import type { SandboxNetworkPolicy, SandboxNetworkRule } from 'eve/sandbox'
import type { VercelSandboxSession } from 'eve/sandbox/vercel'

// The npm registry for `pnpm install`, and Google Fonts for `next build` (next/font/google). GitHub
// credentials only through leases; nothing else, so a prompt-injected command has few places to send data.
const registries: Record<string, readonly SandboxNetworkRule[]> = {
  'registry.npmjs.org': [],
  'fonts.googleapis.com': [],
  'fonts.gstatic.com': [],
}

/** DEV_AGENT_SANDBOX_IMAGE=default: eve's default image, which has no gh (see agent/sandbox.ts). */
export const usesDefaultImage = process.env.DEV_AGENT_SANDBOX_IMAGE?.trim() === 'default'

// The default image downloads the gh release (checksum-verified) at first use: anonymous GitHub
// reads only. Bare entries, so lease rules still go first on github.com.
const ghDownload: Record<string, readonly SandboxNetworkRule[]> = usesDefaultImage
  ? { 'github.com': [], 'release-assets.githubusercontent.com': [], 'objects.githubusercontent.com': [] }
  : {}

const baseAllow: Readonly<Record<string, readonly SandboxNetworkRule[]>> = { ...registries, ...ghDownload }

export const baseNetworkPolicy = { allow: baseAllow } satisfies SandboxNetworkPolicy

export const brokerGitHubLease: GitHubLeaseBroker = async (sandbox, rules) => {
  if (!('setNetworkPolicy' in sandbox) || typeof sandbox.setNetworkPolicy !== 'function') {
    throw new Error('GitHub credential leases require a sandbox provider with setNetworkPolicy().')
  }
  const vercelSandbox = sandbox as VercelSandboxSession
  if (rules === null) {
    await vercelSandbox.setNetworkPolicy(baseNetworkPolicy)
    return
  }
  const allow: Record<string, readonly SandboxNetworkRule[]> = { ...baseAllow }
  for (const [host, leaseRules] of Object.entries(rules)) {
    allow[host] = [...(leaseRules as readonly SandboxNetworkRule[]), ...(baseAllow[host] ?? [])]
  }
  await vercelSandbox.setNetworkPolicy({ ...baseNetworkPolicy, allow })
}
