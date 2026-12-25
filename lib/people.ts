import 'server-only'
import { and, asc, eq, inArray } from 'drizzle-orm'

import { isMentionableHandle } from './accounts/handles'
import { activeMember, profileColumns } from './accounts/membership'
import { fullName } from './accounts/profile'
import { agentsFor } from './agents'
import type { Identities } from './agents'
import { team } from './board'
import { authorOf, externalAuthor } from './board/actors'
import { boardPrincipal } from './board/connection'
import { resolveMentions } from './board/mention-text'
import { INTERNAL_SCOPE, readableChannel } from './channels/visibility'
import type { ReadableChannel } from './channels/visibility'
import { db } from './db'
import { channelMember, profile, user, member } from './db/schema'
import { listExternalAgentIdentities } from './external-agents'
import { MentionError } from './mentions'
import type { PeopleResponse } from './mentions'
import { INTERNAL } from './spaces/identity'
import type { ChatAuthor, WorkspaceActor } from './types'

export interface Viewer {
  userId: string
  isAdmin: boolean
}

export const internalAgents = async () => await listExternalAgentIdentities(INTERNAL)

const activePeople = async (members?: ReadonlySet<string>) => {
  const rows = await db
    .select(profileColumns)
    .from(profile)
    .innerJoin(user, eq(user.id, profile.userId))
    .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
    .where(and(activeMember, members && inArray(profile.userId, [...members])))
    .orderBy(asc(profile.handle))
  return rows.map(({ handle, firstName, lastName }) => ({ handle, name: fullName(firstName, lastName), kind: 'human' as const }))
}

const visibleAgents = (viewer: Viewer, identities: Identities, members?: ReadonlySet<string>) => {
  const builtIn = !members || members.has(viewer.userId) ? agentsFor(viewer) : []
  const external = [...identities.values()]
    .filter((identity) => identity.active && (!members || members.has(identity.userId)))
    .map((identity) => ({ ...externalAuthor(identity), canWrite: identity.canWrite }))
  return [...builtIn, ...external]
}

export const listActors = async (viewer: Viewer): Promise<WorkspaceActor[]> => {
  const [people, identities] = await Promise.all([activePeople(), internalAgents()])
  return [...visibleAgents(viewer, identities), ...people]
}

export const knownAuthors = async (viewer: Viewer) => {
  const [people, identities] = await Promise.all([activePeople(), internalAgents()])
  const listed = new Map([...visibleAgents(viewer, identities), ...people].map(({ handle, name }) => [handle, name]))
  const authorNamed = (handle: string): ChatAuthor => {
    const author = authorOf(handle, identities)
    const name = listed.get(handle)
    return { ...author, name: name ?? (author.kind === 'human' ? `@${handle}` : author.name), listed: name !== undefined }
  }
  return { identities, authorNamed }
}

const memberIds = async (path: string) => {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map((row) => row.userId))
}

export const listMentionable = async (
  viewer: Viewer,
  channel?: ReadableChannel,
  loadIdentities = internalAgents
): Promise<PeopleResponse> => {
  const members = channel?.isPrivate === true ? await memberIds(channel.path) : undefined
  const [people, identities] = await Promise.all([activePeople(members), loadIdentities()])
  return {
    people,
    agents: visibleAgents(viewer, identities, members).filter((agent) => isMentionableHandle(agent.handle)),
  }
}

export const withExactMentions = async (
  text: string,
  viewer: Viewer,
  path: string,
  { to, identities = internalAgents }: { to?: string; identities?: () => Promise<Identities> } = {}
): Promise<string> => {
  if (to === undefined && !text.includes('@')) {
    return text
  }
  const channel = await readableChannel(db, path, viewer.userId, INTERNAL_SCOPE)
  if (!channel) {
    throw new MentionError('channel')
  }
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, channel, identities), boardPrincipal(team)])
  return resolveMentions(text, [...people, ...agents], principal, { to })
}
