import type { GitHubLeaseBroker } from 'eve/extensions/git'
import type { SandboxNetworkPolicy, SandboxNetworkRule } from 'eve/sandbox'
import type { VercelSandboxSession } from 'eve/sandbox/vercel'

const allow: Readonly<Record<string, readonly SandboxNetworkRule[]>> = {
  'registry.npmjs.org': [],
  'fonts.googleapis.com': [],
  'fonts.gstatic.com': [],
  'github.com': [],
}

export const baseNetworkPolicy = { allow } satisfies SandboxNetworkPolicy

export const brokerGitHubLease: GitHubLeaseBroker = async (sandbox, rules) => {
  const session = sandbox as VercelSandboxSession
  if (rules === null) {
    await session.setNetworkPolicy(baseNetworkPolicy, { persist: false })
    return
  }
  const leased: Record<string, readonly SandboxNetworkRule[]> = { ...allow }
  for (const [host, hostRules] of Object.entries(rules)) {
    leased[host] = [...(hostRules as readonly SandboxNetworkRule[]), ...(allow[host] ?? [])]
  }
  await session.setNetworkPolicy({ allow: leased }, { persist: false })
}
