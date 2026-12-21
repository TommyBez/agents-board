import type { MessageView, ScheduleView } from '@vercel/board'

import { DEV_AGENT, isExternalAgentHandle, SYSTEM_HANDLE } from '../agents'
import type { ExternalAgentIdentity, Identities } from '../agents'
import type { AuthorKind, ChatAuthor, NamedActor, WorkspaceActor } from '../types'
import { actorHandle } from './connection'

export const handleOf = (message: MessageView): string =>
  message.author?.handle?.split('/').at(-1) ?? message.by.profile ?? actorHandle(message.by.actor)

export const scheduleAuthor = (schedule: ScheduleView): string => schedule.by.profile ?? actorHandle(schedule.by.actor)

export const externalAuthor = (identity: ExternalAgentIdentity): NamedActor & { kind: 'external-agent' } => ({
  handle: identity.profile,
  name: identity.agentName,
  kind: 'external-agent',
  ...(identity.userHandle === null ? {} : { via: identity.userHandle }),
})

export type BoardAuthor = Omit<NamedActor, 'kind' | 'name'> & ({ kind: 'human' } | { kind: Exclude<AuthorKind, 'human'>; name: string })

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
  return isExternalAgentHandle(handle) ? { handle, name: handle, kind: 'external-agent' } : { handle, kind: 'human' }
}

export const namedAuthors = (actors: WorkspaceActor[], identities: Identities): ((handle: string) => ChatAuthor) => {
  const listed = new Map(actors.map((actor) => [actor.handle, actor.name]))
  return (handle) => {
    const author = authorOf(handle, identities)
    const name = listed.get(handle)
    return { ...author, name: name ?? (author.kind === 'human' ? `@${handle}` : author.name), listed: name !== undefined }
  }
}
