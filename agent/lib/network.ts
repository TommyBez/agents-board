// The sandbox's network policy. No credential of any kind is in it: GitHub writes happen on the agent
// server (lib/github.ts), so a prompt-injected command has nothing to steal and few places to send data.
import type { SandboxNetworkPolicy, SandboxNetworkRule } from 'eve/sandbox'

const allow: Readonly<Record<string, readonly SandboxNetworkRule[]>> = {
  // `pnpm install`
  'registry.npmjs.org': [],
  // `next build` (next/font/google)
  'fonts.googleapis.com': [],
  'fonts.gstatic.com': [],
  // Anonymous `git clone` / `git fetch` of the public repository.
  'github.com': [],
}

export const baseNetworkPolicy = { allow } satisfies SandboxNetworkPolicy
