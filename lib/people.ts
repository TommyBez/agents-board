import 'server-only'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { isMentionableHandle } from './accounts/handles'
import { activeMember, profileColumns } from './accounts/membership'
import { fullName } from './accounts/profile'
import { agentsFor, type Identities } from './agents'
import { team } from './board'
import { externalAuthor } from './board/actors'
import { boardPrincipal } from './board/connection'
import { resolveMentions } from './board/mention-text'
import { INTERNAL_SCOPE, readableChannel, type ReadableChannel } from './channels/visibility'
import { db, pool } from './db'
import { channelMember, profile, user, member } from './db/schema'
import { listExternalAgentIdentities } from './external-agents'
import { MentionError, type PeopleResponse } from './mentions'
import { INTERNAL } from './spaces/identity'
import type { WorkspaceActor } from './types'

export type Viewer = { userId: string; isAdmin: boolean }

export const internalAgents = () => listExternalAgentIdentities(INTERNAL)

async function activePeople(members?: ReadonlySet<string>) {
  const rows = await db
    .select(profileColumns)
    .from(profile)
    .innerJoin(user, eq(user.id, profile.userId))
    .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
    .where(and(activeMember, members && inArray(profile.userId, [...members])))
    .orderBy(asc(profile.handle))
  return rows.map(({ handle, firstName, lastName }) => ({ handle, name: fullName(firstName, lastName), kind: 'human' as const }))
}

function visibleAgents(viewer: Viewer, identities: Identities, members?: ReadonlySet<string>) {
  const builtIn = !members || members.has(viewer.userId) ? agentsFor(viewer) : []
  const external = [...identities.values()]
    .filter((identity) => identity.active && (!members || members.has(identity.userId)))
    .map((identity) => ({ ...externalAuthor(identity), canWrite: identity.canWrite }))
  return [...builtIn, ...external]
}

export async function listActors(viewer: Viewer): Promise<WorkspaceActor[]> {
  const [people, identities] = await Promise.all([activePeople(), internalAgents()])
  return [...visibleAgents(viewer, identities), ...people]
}

async function memberIds(path: string) {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map((row) => row.userId))
}

export async function listMentionable(
  viewer: Viewer,
  channel?: ReadableChannel,
  loadIdentities = internalAgents,
): Promise<PeopleResponse> {
  const members = channel?.isPrivate ? await memberIds(channel.path) : undefined
  const [people, identities] = await Promise.all([activePeople(members), loadIdentities()])
  return {
    people,
    agents: visibleAgents(viewer, identities, members).filter((agent) => isMentionableHandle(agent.handle)),
  }
}

export async function withExactMentions(
  text: string,
  viewer: Viewer,
  path: string,
  { to, identities = internalAgents }: { to?: string; identities?: () => Promise<Identities> } = {},
): Promise<string> {
  if (to === undefined && !text.includes('@')) return text
  const channel = await readableChannel(pool, path, viewer.userId, INTERNAL_SCOPE)
  if (!channel) throw new MentionError('channel')
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, channel, identities), boardPrincipal(team)])
  return resolveMentions(text, [...people, ...agents], principal, { to })
}
