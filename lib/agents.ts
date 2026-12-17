import { namesProfile } from './board/connection'

export const MAX_PROFILE = 32
export const DEV_PROFILE = 'dev'
export const DEV_AGENT = { handle: DEV_PROFILE, name: 'Dev', role: 'Sviluppatore', kind: 'agent' } as const
export const SYSTEM_HANDLE = 't-board'
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([DEV_PROFILE, SYSTEM_HANDLE, 'admin', 'client', 'me'])

export const EXTERNAL_AGENT_SEPARATOR = '--'

export interface ExternalAgentIdentity {
  profile: string
  agentName: string
  userId: string
  userHandle: string | null
  active: boolean
  canWrite: boolean
  lastSeenAt: Date
  purpose: string
  contacted: boolean
}

export type Identities = ReadonlyMap<string, ExternalAgentIdentity>

export function isExternalAgentHandle(handle: string): boolean {
  return handle.includes(EXTERNAL_AGENT_SEPARATOR)
}

export function agentsFor(viewer: { isAdmin: boolean }) {
  return viewer.isAdmin ? [DEV_AGENT] : []
}

export function isDevActorId(actor: string | null | undefined): boolean {
  return typeof actor === 'string' && namesProfile(actor, DEV_PROFILE)
}
