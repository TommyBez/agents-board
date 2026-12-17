import type { MessageView, ScheduleView } from '@vercel/board'
import { DEV_AGENT, isExternalAgentHandle, SYSTEM_HANDLE, type ExternalAgentIdentity, type Identities } from '../agents'
import type { ChatAuthor, NamedActor } from '../types'
import { actorHandle } from './connection'

export function handleOf(message: MessageView): string {
  return message.author?.handle?.split('/').at(-1) ?? message.by.profile ?? actorHandle(message.by.actor)
}

export function scheduleAuthor(schedule: ScheduleView): string {
  return schedule.by.profile ?? actorHandle(schedule.by.actor)
}

export function externalAuthor(identity: ExternalAgentIdentity): NamedActor & { kind: 'external-agent' } {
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
  if (handle === SYSTEM_HANDLE) return { handle, name: 'T-Board', kind: 'agent' }
  if (handle === DEV_AGENT.handle) return { handle, name: DEV_AGENT.name, kind: 'agent' }
  return isExternalAgentHandle(handle) ? { handle, name: handle, kind: 'external-agent' } : { handle, kind: 'human' }
}
