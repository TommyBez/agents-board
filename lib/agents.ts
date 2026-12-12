// Eve imports this module by relative path: no 'server-only', no '@/' alias.
import { namesProfile } from './board/connection'

/** Board's longest profile name. */
export const MAX_PROFILE = 32
export const DEV_PROFILE = 'dev'
export const DEV_AGENT = { handle: DEV_PROFILE, name: 'Dev', role: 'Sviluppatore', kind: 'agent' } as const
export const SYSTEM_HANDLE = 'bacheca'
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([DEV_PROFILE, SYSTEM_HANDLE, 'admin', 'client', 'me'])

// An external agent's Board profile is "<agent>--<person>". No person's handle contains the separator.
export const EXTERNAL_AGENT_SEPARATOR = '--'

export function isExternalAgentHandle(handle: string): boolean {
  return handle.includes(EXTERNAL_AGENT_SEPARATOR)
}

export function agentsFor(viewer: { isAdmin: boolean }) {
  return viewer.isAdmin ? [DEV_AGENT] : []
}

export function isDevActorId(actor: string | null | undefined): boolean {
  return typeof actor === 'string' && namesProfile(actor, DEV_PROFILE)
}
