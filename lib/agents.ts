import { namesProfile } from './board/connection'

export const DEV_PROFILE = 'dev'
export const DEV_AGENT = { handle: DEV_PROFILE, name: 'Dev', role: 'Sviluppatore', kind: 'agent' } as const
export const SYSTEM_HANDLE = 'bacheca'
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([DEV_PROFILE, SYSTEM_HANDLE, 'admin', 'client', 'me'])

export function agentsFor(viewer: { isAdmin: boolean }) {
  return viewer.isAdmin ? [DEV_AGENT] : []
}

export function isDevActorId(actor: string | null | undefined): boolean {
  return typeof actor === 'string' && namesProfile(actor, DEV_PROFILE)
}
