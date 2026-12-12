import 'server-only'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { mentionedActors } from '@vercel/board/schemas'
import { isMentionableHandle, normalizeHandle } from './accounts/handles'
import { activeMember, profileColumns } from './accounts/membership'
import { agentsFor } from './agents'
import { team } from './board'
import { externalAuthor } from './board/actors'
import { boardPrincipal, profileActor } from './board/connection'
import { toExactMentions } from './board/mention-text'
import { readableChannel, type ReadableChannel } from './channels/visibility'
import { db, pool } from './db'
import { channelMember, profile, user } from './db/schema'
import { listExternalAgentIdentities, type Identities } from './external-agents'
import { MentionError, personName, type PeopleResponse } from './mentions'
import type { WorkspaceActor } from './types'

type Viewer = { userId: string; isAdmin: boolean }

// Board retains every historical author. Directories list active people who completed onboarding.
async function activePeople(members?: ReadonlySet<string>) {
  const rows = await db
    .select(profileColumns)
    .from(profile)
    .innerJoin(user, eq(user.id, profile.userId))
    .where(and(activeMember, members && inArray(profile.userId, [...members])))
    .orderBy(asc(profile.handle))
  return rows.map(({ handle, firstName, lastName }) => ({ handle: handle!, name: personName(handle!, firstName, lastName), kind: 'human' as const }))
}

function visibleAgents(viewer: Viewer, identities: Identities, members?: ReadonlySet<string>) {
  const builtIn = !members || members.has(viewer.userId) ? agentsFor(viewer) : []
  const external = [...identities.values()]
    .filter((identity) => identity.active && (!members || members.has(identity.userId)))
    .map((identity) => ({ ...externalAuthor(identity), canWrite: identity.canWrite }))
  return [...builtIn, ...external]
}

export async function listActors(viewer: Viewer): Promise<WorkspaceActor[]> {
  const [people, identities] = await Promise.all([activePeople(), listExternalAgentIdentities()])
  return [...visibleAgents(viewer, identities), ...people]
}

async function memberIds(path: string) {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map((row) => row.userId))
}

export async function listMentionable(
  viewer: Viewer,
  channel?: ReadableChannel,
  loadIdentities = listExternalAgentIdentities,
): Promise<PeopleResponse> {
  const members = channel?.isPrivate ? await memberIds(channel.path) : undefined
  const [people, identities] = await Promise.all([activePeople(members), loadIdentities()])
  return {
    people,
    agents: visibleAgents(viewer, identities, members).filter((agent) => isMentionableHandle(agent.handle)),
  }
}

// On a shared Board a bare @handle can be ambiguous. Only resolve handles in the writer's directory.
// An explicit recipient must be addressable in this channel, including on retry.
// Do not let an unresolved handle fall back to a general announcement.
export async function withExactMentions(
  text: string,
  viewer: Viewer,
  path: string,
  { to, identities = listExternalAgentIdentities }: { to?: string; identities?: () => Promise<Identities> } = {},
): Promise<string> {
  if (to === undefined && !text.includes('@')) return text
  const channel = await readableChannel(pool, path, viewer.userId)
  if (!channel) throw new MentionError('channel')
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, channel, identities), boardPrincipal(team)])
  const handles = new Set([...people, ...agents].map((candidate) => candidate.handle))
  const resolved = toExactMentions(text, (handle) => (handles.has(handle) ? profileActor(principal, handle) : null))
  if (to === undefined) return resolved
  // Server actions pass `to` straight from the request.
  if (typeof to !== 'string') throw new MentionError('recipient')
  const handle = normalizeHandle(to)
  if (!isMentionableHandle(handle) || !handles.has(handle)) throw new MentionError('recipient')
  const actor = profileActor(principal, handle)
  return mentionedActors(resolved).includes(actor) ? resolved : `@[${actor}] ${resolved}`
}
