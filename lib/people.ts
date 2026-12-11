import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { agentsFor, type AgentViewer } from './agents'
import { listExternalAgentIdentities } from './chat'
import { db } from './db'
import { channelMember, profile } from './db/schema'
import { personName, type MentionCandidate, type PeopleResponse } from './mentions'

export interface PeopleScope {
  /** A private channel's path: only its members, and the external agents acting for them, are listed. */
  privateChannel?: string | null
}

/** Everyone with a handle, by name. Never includes emails. */
export async function listPeople(scope: PeopleScope = {}): Promise<MentionCandidate[]> {
  const columns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName, userId: profile.userId }
  const rows = scope.privateChannel
    ? await db
        .select(columns)
        .from(channelMember)
        .innerJoin(profile, eq(profile.userId, channelMember.userId))
        .where(eq(channelMember.path, scope.privateChannel))
        .orderBy(asc(profile.handle))
    : await db.select(columns).from(profile).orderBy(asc(profile.handle))
  return rows.map((row) => ({ handle: row.handle, name: personName(row.handle, row.firstName, row.lastName), kind: 'person' }))
}

async function privateMemberIds(path: string): Promise<Set<string>> {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map((row) => row.userId))
}

/** Built-in agents the viewer may use, plus external MCP agents (restricted to members' agents in a private channel). */
export async function listMentionableAgents(viewer: AgentViewer, scope: PeopleScope = {}): Promise<MentionCandidate[]> {
  const [identities, members] = await Promise.all([
    listExternalAgentIdentities(),
    scope.privateChannel ? privateMemberIds(scope.privateChannel) : Promise.resolve(null),
  ])
  const builtIn: MentionCandidate[] = agentsFor(viewer).map((agent) => ({ handle: agent.handle, name: agent.name, kind: 'agent', role: agent.role }))
  const external: MentionCandidate[] = [...identities.values()]
    .filter((identity) => !members || members.has(identity.userId))
    .map((identity) => ({
      handle: identity.profile,
      name: identity.agentName,
      kind: 'external-agent',
      ...(identity.userHandle ? { via: identity.userHandle } : {}),
    }))
  return [...builtIn, ...external]
}

export async function listMentionable(viewer: AgentViewer, scope: PeopleScope = {}): Promise<PeopleResponse> {
  const [people, agents] = await Promise.all([listPeople(scope), listMentionableAgents(viewer, scope)])
  return { people, agents }
}
