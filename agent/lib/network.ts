// The sandbox's network policy. No credential of any kind is in it: GitHub writes happen on the agent
// server (agent/lib/github.ts), and the read-only token that clones the repository is added by the firewall
// only while tools/sync_repository.ts runs git, so a prompt-injected command has nothing to steal.
import type { GitHubLeaseBroker } from 'eve/extensions/git'
import type { SandboxNetworkPolicy, SandboxNetworkRule } from 'eve/sandbox'
import type { VercelSandboxSession } from 'eve/sandbox/vercel'

const allow: Readonly<Record<string, readonly SandboxNetworkRule[]>> = {
  // `pnpm install`
  'registry.npmjs.org': [],
  // `next build` (next/font/google)
  'fonts.googleapis.com': [],
  'fonts.gstatic.com': [],
  // `git clone` / `git fetch`; the credential rule is leased onto this host per command.
  'github.com': [],
}

export const baseNetworkPolicy = { allow } satisfies SandboxNetworkPolicy

// eve's documented lease broker (docs: code extension, "Install credential leases with broker"): the
// lease rules go ahead of the host's base rules for one command, then the base policy comes back.
export const brokerGitHubLease: GitHubLeaseBroker = async (sandbox, rules) => {
  const session = sandbox as VercelSandboxSession
  if (rules === null) {
    await session.setNetworkPolicy(baseNetworkPolicy, { persist: false })
    return
  }
  const leased: Record<string, readonly SandboxNetworkRule[]> = { ...allow }
  for (const [host, hostRules] of Object.entries(rules)) leased[host] = [...(hostRules as readonly SandboxNetworkRule[]), ...(allow[host] ?? [])]
  await session.setNetworkPolicy({ allow: leased }, { persist: false })
}
