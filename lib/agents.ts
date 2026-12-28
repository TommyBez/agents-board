import { namesProfile } from './board/connection'

export const MAX_PROFILE = 32
export const DEV_PROFILE = 'dev'
export const DEV_AGENT = { handle: DEV_PROFILE, name: 'Dev', role: 'Sviluppatore', kind: 'agent' } as const
export const INTERNAL_AGENTS = [DEV_AGENT] as const
export const AGENT_LEVELS = ['disabled', 'administrator', 'team', 'everyone'] as const
export type AgentLevel = (typeof AGENT_LEVELS)[number]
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
}

export type Identities = ReadonlyMap<string, ExternalAgentIdentity>

export const isExternalAgentHandle = (handle: string): boolean => handle.includes(EXTERNAL_AGENT_SEPARATOR)

export const isDevActorId = (actor: string | null | undefined): boolean => typeof actor === 'string' && namesProfile(actor, DEV_PROFILE)
