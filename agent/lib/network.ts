import type { GitHubLeaseBroker, GitHubLeaseRule } from 'eve/extensions/git'
import type { SandboxNetworkPolicy, SandboxNetworkRule, SandboxSession } from 'eve/sandbox'
import type { VercelSandboxSession } from 'eve/sandbox/vercel'

const allow: Readonly<Record<string, readonly SandboxNetworkRule[]>> = {
  'registry.npmjs.org': [],
  'fonts.googleapis.com': [],
  'fonts.gstatic.com': [],
  'github.com': [],
}

export const baseNetworkPolicy = { allow } satisfies SandboxNetworkPolicy

const isVercelSandbox = (sandbox: SandboxSession): sandbox is VercelSandboxSession => 'setNetworkPolicy' in sandbox

const hasExactMatchers = (rule: GitHubLeaseRule): rule is GitHubLeaseRule & SandboxNetworkRule =>
  (rule.match?.headers ?? []).every(({ value }) => !value || (value.exact === undefined) !== (value.regex === undefined))

export const brokerGitHubLease: GitHubLeaseBroker = async (sandbox, rules) => {
  if (!isVercelSandbox(sandbox)) {
    throw new Error('GitHub access needs a Vercel sandbox.')
  }
  if (rules === null) {
    await sandbox.setNetworkPolicy(baseNetworkPolicy, { persist: false })
    return
  }
  const leased: Record<string, readonly SandboxNetworkRule[]> = { ...allow }
  for (const [host, hostRules] of Object.entries(rules)) {
    if (!hostRules.every(hasExactMatchers)) {
      throw new Error(`Ambiguous GitHub network rule for ${host}.`)
    }
    leased[host] = [...hostRules, ...(allow[host] ?? [])]
  }
  await sandbox.setNetworkPolicy({ allow: leased }, { persist: false })
}
