import type { MessageView, ScheduleView } from '@vercel/board'
import { DEV_AGENT, SYSTEM_HANDLE } from '../agents'
import type { ChatAuthor } from '../types'

interface ExternalAgentIdentity {
  profile: string
  agentName: string
  userId: string
  userHandle: string | null
  active: boolean
  canWrite?: boolean
}

export type Identities = ReadonlyMap<string, ExternalAgentIdentity>

export function actorHandle(actor: string): string {
  return actor.split(/[:+/]/).at(-1) ?? actor
}

export function handleOf(message: MessageView): string {
  return message.author?.handle?.split('/').at(-1) ?? message.by.profile ?? actorHandle(message.by.actor)
}

export function scheduleAuthor(schedule: ScheduleView): string {
  return schedule.by.profile ?? actorHandle(schedule.by.actor)
}

export function externalAuthor(identity: ExternalAgentIdentity): ChatAuthor & { kind: 'external-agent' } {
  return {
    handle: identity.profile,
    name: identity.agentName,
    kind: 'external-agent',
    ...(identity.userHandle ? { via: identity.userHandle } : {}),
  }
}

export function authorOf(handle: string, identities: Identities): ChatAuthor {
  const identity = identities.get(handle)
  if (identity) return externalAuthor(identity)
  if (handle === SYSTEM_HANDLE) return { handle, name: 'Bacheca', kind: 'agent' }
  if (handle === DEV_AGENT.handle) return { handle, name: DEV_AGENT.name, kind: 'agent' }
  // Even after the identity disappears, a double hyphen cannot belong to a person.
  return { handle, name: handle, kind: handle.includes('--') ? 'external-agent' : 'human' }
}
