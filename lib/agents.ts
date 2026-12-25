import { namesProfile } from './board/connection'
import type { externalIdentities } from './recipients'

export const MAX_PROFILE = 32
export const DEV_PROFILE = 'dev'
export const DEV_AGENT = { handle: DEV_PROFILE, name: 'Dev', role: 'Sviluppatore', kind: 'agent' } as const
export const SYSTEM_HANDLE = 't-board'
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([DEV_PROFILE, SYSTEM_HANDLE, 'admin', 'client', 'me'])

export const EXTERNAL_AGENT_SEPARATOR = '--'

export type Identities = Awaited<ReturnType<typeof externalIdentities>>
export type ExternalAgentIdentity = NonNullable<ReturnType<Identities['get']>>

export const agentsFor = (viewer: { isAdmin: boolean }) => (viewer.isAdmin ? [DEV_AGENT] : [])

export const isDevActorId = (actor: string | null | undefined): boolean => typeof actor === 'string' && namesProfile(actor, DEV_PROFILE)
