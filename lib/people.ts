import 'server-only'
import { and, asc, eq, sql } from 'drizzle-orm'
import { agentsFor, type AgentViewer } from './agents'
import { isMentionableHandle, isValidPersonHandle } from './board-actors'
import { activeIdentities, listExternalAgentIdentities } from './chat'
import { db } from './db'
import { channelMember, profile, user } from './db/schema'
import { personName, toExactMentions, type MentionCandidate, type PeopleResponse } from './mentions'
import { appPrincipal } from './board'

export interface PeopleScope {
  /** A private channel's path: only its members, and the external agents acting for them, are listed. */
  privateChannel?: string | null
}

/** Who is asking: the built-in agents they may use depend on `isAdmin`; in a private channel, on `userId` too. */
export interface PeopleViewer extends AgentViewer {
  userId?: string
}

// Only handles Board can turn into a mention: anything else would be inserted and then stay plain text.
function mentionable(candidates: MentionCandidate[]): MentionCandidate[] {
  return candidates.filter((candidate) => isMentionableHandle(candidate.handle))
}

/**
 * Everyone who can be mentioned, by name: a handle valid under the current rules (legacy handles wait for
 * re-onboarding), a verified email and no suspension. Never includes emails.
 */
export async function listPeople(scope: PeopleScope = {}): Promise<MentionCandidate[]> {
  const columns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName, userId: profile.userId }
  const usable = and(
    eq(user.emailVerified, true),
    sql`not (coalesce(${user.banned}, false) and (${user.banExpires} is null or ${user.banExpires} > now()))`,
  )
  const rows = scope.privateChannel
    ? await db
        .select(columns)
        .from(channelMember)
        .innerJoin(profile, eq(profile.userId, channelMember.userId))
        .innerJoin(user, eq(user.id, profile.userId))
        .where(and(eq(channelMember.path, scope.privateChannel), usable))
        .orderBy(asc(profile.handle))
    : await db.select(columns).from(profile).innerJoin(user, eq(user.id, profile.userId)).where(usable).orderBy(asc(profile.handle))
  return rows
    .filter((row) => isValidPersonHandle(row.handle))
    .map((row) => ({ handle: row.handle, name: personName(row.handle, row.firstName, row.lastName), kind: 'person' }))
}

async function privateMemberIds(path: string): Promise<Set<string>> {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map((row) => row.userId))
}

/**
 * Built-in agents the viewer may use, plus active external MCP agents (restricted to members' agents in a
 * private channel). In a private channel the developer agent is offered only when the administrator (the
 * only one who may use it) is a member, as the agent itself only acts there for a member administrator.
 */
export async function listMentionableAgents(viewer: PeopleViewer, scope: PeopleScope = {}): Promise<MentionCandidate[]> {
  const [identities, members] = await Promise.all([
    listExternalAgentIdentities().then(activeIdentities),
    scope.privateChannel ? privateMemberIds(scope.privateChannel) : Promise.resolve(null),
  ])
  const builtIn: MentionCandidate[] =
    members && !(viewer.userId && members.has(viewer.userId))
      ? []
      : agentsFor(viewer).map((agent) => ({ handle: agent.handle, name: agent.name, kind: 'agent', role: agent.role }))
  const external: MentionCandidate[] = identities
    .filter((identity) => !members || members.has(identity.userId))
    .map((identity) => ({
      handle: identity.profile,
      name: identity.agentName,
      kind: 'external-agent',
      ...(identity.userHandle ? { via: identity.userHandle } : {}),
    }))
  return mentionable([...builtIn, ...external])
}

export async function listMentionable(viewer: PeopleViewer, scope: PeopleScope = {}): Promise<PeopleResponse> {
  const [people, agents] = await Promise.all([listPeople(scope), listMentionableAgents(viewer, scope)])
  return { people, agents }
}

/**
 * The text as Board should store it: every @handle the writer could pick from their directory (the same
 * scope the composer suggests) becomes an exact `@[actor-id]`, since all app profiles write under the
 * app's principal. Anything else stays as written, and Board reports it back as unresolved.
 */
export async function withExactMentions(text: string, viewer: PeopleViewer, scope: PeopleScope = {}): Promise<string> {
  if (!text.includes('@')) return text
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, scope), appPrincipal()])
  const handles = new Set([...people, ...agents].map((candidate) => candidate.handle))
  return toExactMentions(text, (handle) => (handles.has(handle) ? `${principal}+${handle}` : null))
}
