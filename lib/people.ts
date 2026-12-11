import 'server-only'
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { isMentionableHandle } from './accounts/handles'
import { accountNotSuspended, profileColumns } from './accounts/membership'
import { agentsFor } from './agents'
import { team } from './board'
import { externalAuthor, type Identities } from './board/actors'
import { boardPrincipal, profileActor } from './board/connection'
import { toExactMentions } from './board/mention-text'
import { readableChannel, type ReadableChannel } from './channels/visibility'
import { db, pool } from './db'
import { channelMember, profile, user } from './db/schema'
import { listExternalAgentIdentities } from './mcp/directory'
import { personName, type PeopleResponse } from './mentions'
import type { WorkspaceActor } from './types'

type Viewer = { userId: string; isAdmin: boolean }

function visibleAgents(viewer: Viewer, identities: Identities, members?: Set<string>) {
  const builtIn = !members || members.has(viewer.userId) ? agentsFor(viewer) : []
  const external = [...identities.values()]
    .filter((identity) => identity.active && (!members || members.has(identity.userId)))
    .map(externalAuthor)
  return [...builtIn, ...external]
}

// Board retains every historical author. The sidebar lists people who completed onboarding.
export async function listActors(viewer: Viewer): Promise<WorkspaceActor[]> {
  const [people, identities] = await Promise.all([
    db.select({ handle: profile.handle }).from(profile).where(isNotNull(profile.onboardedAt)),
    listExternalAgentIdentities(),
  ])
  const humans = people
    .sort((a, b) => a.handle.localeCompare(b.handle))
    .map(({ handle }) => ({ handle, kind: 'human' as const, name: handle }))
  return [...visibleAgents(viewer, identities), ...humans]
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
  const [rows, identities] = await Promise.all([
    db.select(profileColumns)
      .from(profile)
      .innerJoin(user, eq(user.id, profile.userId))
      .where(and(eq(user.emailVerified, true), accountNotSuspended, members && inArray(profile.userId, [...members])))
      .orderBy(asc(profile.handle)),
    loadIdentities(),
  ])
  return {
    people: rows.map(({ handle, firstName, lastName }) => ({ handle, name: personName(handle, firstName, lastName), kind: 'person' })),
    agents: visibleAgents(viewer, identities, members).filter((agent) => isMentionableHandle(agent.handle)),
  }
}

// On a shared Board a bare @handle can be ambiguous. Only resolve handles in the writer's directory.
export async function withExactMentions(text: string, viewer: Viewer, path: string, loadIdentities = listExternalAgentIdentities): Promise<string> {
  if (!text.includes('@')) return text
  const channel = await readableChannel(pool, path, viewer.userId)
  if (!channel) throw new Error('Channel access was withdrawn')
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, channel, loadIdentities), boardPrincipal(team)])
  const handles = new Set([...people, ...agents].map((candidate) => candidate.handle))
  return toExactMentions(text, (handle) => (handles.has(handle) ? profileActor(principal, handle) : null))
}
