import type { MessageView, ScheduleView } from '@vercel/board'

import { DEV_AGENT, EXTERNAL_AGENT_SEPARATOR, SYSTEM_HANDLE } from '../agents'
import type { ExternalAgentIdentity, Identities } from '../agents'
import type { AuthorKind, NamedActor } from '../types'
import { actorHandle } from './connection'
import { mentionsAsHandles } from './mention-text'

export const handleOf = (message: MessageView): string =>
  message.author?.handle?.split('/').at(-1) ?? message.by.profile ?? actorHandle(message.by.actor)

export const scheduleAuthor = (schedule: ScheduleView): string => schedule.by.profile ?? actorHandle(schedule.by.actor)

export const scheduleView = (schedule: ScheduleView) => {
  const { id, channel, re: thread, text, state, next, every, until, times, sent } = schedule
  return { id, channel, thread, text: mentionsAsHandles(text), state, next, every, until, times, sent, by: scheduleAuthor(schedule) }
}

export const externalAuthor = (identity: ExternalAgentIdentity): NamedActor & { kind: 'external-agent' } => ({
  handle: identity.profile,
  name: identity.agentName,
  kind: 'external-agent',
  ...(identity.userHandle === null ? {} : { via: identity.userHandle }),
})

type BoardAuthor = Omit<NamedActor, 'kind' | 'name'> & ({ kind: 'human' } | { kind: Exclude<AuthorKind, 'human'>; name: string })

export const authorOf = (handle: string, identities: Identities): BoardAuthor => {
  const identity = identities.get(handle)
  if (identity) {
    return externalAuthor(identity)
  }
  if (handle === SYSTEM_HANDLE) {
    return { handle, name: 'T-Board', kind: 'agent' }
  }
  if (handle === DEV_AGENT.handle) {
    return { handle, name: DEV_AGENT.name, kind: 'agent' }
  }
  return handle.includes(EXTERNAL_AGENT_SEPARATOR) ? { handle, name: handle, kind: 'external-agent' } : { handle, kind: 'human' }
}
