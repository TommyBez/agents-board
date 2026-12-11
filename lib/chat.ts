import 'server-only'
import type { MessageView } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { team, DEFAULT_CHANNELS } from './board'
import { AGENTS, RESERVED_HANDLES, SYSTEM_HANDLE, agentsFor, isBuiltInAgent, type AgentViewer } from './agents'
import { getSessionUser } from './session'
import { getPrivateChannelAccess } from './channel-access'
import { db } from './db'
import { mcpAgentIdentity, profile } from './db/schema'
import type { AuthorKind, ChannelSummary, ChatAuthor, ChatMessage, ChatThread, WorkspaceActor } from './types'

export async function getViewer(): Promise<string | null> {
  return (await getSessionUser())?.handle ?? null
}

/**
 * Handle syntax for people. It is also a Board profile name, so it follows Board's rules
 * (a letter first, then letters, digits and hyphens). "--" is left to MCP agent identities.
 */
export function isValidHandle(handle: string): boolean {
  return /^[a-z][a-z0-9-]{1,23}$/.test(handle) && !handle.includes('--') && !RESERVED_HANDLES.has(handle)
}

/** True when a person cannot take this handle: a built-in or system name, or an MCP agent identity. */
export async function isReservedHandle(handle: string): Promise<boolean> {
  if (RESERVED_HANDLES.has(handle)) return true
  const [row] = await db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(eq(mcpAgentIdentity.profile, handle)).limit(1)
  return row !== undefined
}

/** isValidHandle plus the database check against MCP agent identities: use it when a person picks a handle. */
export async function isClaimableHandle(handle: string): Promise<boolean> {
  return isValidHandle(handle) && !(await isReservedHandle(handle))
}

export interface ExternalAgentIdentity {
  profile: string
  agentName: string
  avatar: string | null
  userId: string
  userHandle: string | null
}

/** External agents connected over MCP, by the Board profile name they write as. */
export async function listExternalAgentIdentities(): Promise<Map<string, ExternalAgentIdentity>> {
  const rows = await db
    .select({
      profile: mcpAgentIdentity.profile,
      agentName: mcpAgentIdentity.agentName,
      avatar: mcpAgentIdentity.avatar,
      userId: mcpAgentIdentity.userId,
      userHandle: profile.handle,
    })
    .from(mcpAgentIdentity)
    .leftJoin(profile, eq(profile.userId, mcpAgentIdentity.userId))
  return new Map(rows.map((row) => [row.profile, row]))
}

type Identities = Map<string, ExternalAgentIdentity>

function authorKind(handle: string, identities: Identities): AuthorKind {
  if (isBuiltInAgent(handle) || handle === SYSTEM_HANDLE) return 'agent'
  // People's handles never contain "--": a deleted identity still reads as an agent, not a person.
  if (identities.has(handle) || handle.includes('--')) return 'external-agent'
  return 'human'
}

export function authorOf(handle: string, identities: Identities): ChatAuthor {
  const identity = identities.get(handle)
  if (identity) return { handle, name: identity.agentName, kind: 'external-agent', ...(identity.userHandle ? { via: identity.userHandle } : {}) }
  if (handle === SYSTEM_HANDLE) return { handle, name: 'Bacheca', kind: 'agent' }
  return { handle, name: isBuiltInAgent(handle) ? AGENTS[handle].name : handle, kind: authorKind(handle, identities) }
}

function actorIs(actor: string, handle: string): boolean {
  return actor.endsWith(`:${handle}`) || actor.endsWith(`+${handle}`) || actor.endsWith(`/${handle}`)
}

function isAgentActor(actor: string): boolean {
  return Object.keys(AGENTS).some((agent) => actorIs(actor, agent))
}

/** The handle a message is shown under: a person's handle, a built-in agent's, or an external agent's profile. */
export function handleOf(message: MessageView): string {
  const profile = message.by.profile ?? message.by.actor.split(':').at(-1) ?? 'sconosciuto'
  return message.author?.handle?.split('/').at(-1) ?? profile
}

/** The text with each stored mention (`@[actor-id]`) written back as the `@handle` people type. */
export function mentionsAsHandles(text: string, actorNames: Map<string, string>): string {
  return text.replace(/@\[([^\]]+)\]/g, (_, id: string) => `@${actorNames.get(id) ?? id.split(/[:+/]/).at(-1)}`)
}

export function toChatMessage(message: MessageView, actorNames: Map<string, string>, viewer: string | null, identities: Identities = new Map()): ChatMessage {
  const handle = handleOf(message)
  const text = mentionsAsHandles(message.text, actorNames)
  return {
    id: message.id,
    channel: message.channel,
    text,
    re: message.re,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author: authorOf(handle, identities),
    labels: message.labels,
    thinking: Object.keys(AGENTS).filter((agent) => (message.reactions.eyes ?? []).some((actor) => actorIs(actor, agent))),
    reactions: Object.entries(message.reactions)
      .map(([emoji, actors]) => [emoji, emoji === 'eyes' ? actors.filter((actor) => !isAgentActor(actor)) : actors] as const)
      .filter(([, actors]) => actors.length > 0)
      .map(([emoji, actors]) => ({
        emoji,
        count: actors.length,
        mine: viewer !== null && actors.some((actor) => actorIs(actor, viewer)),
      })),
  }
}

/** Board actor IDs to the handle the app shows, for turning stored mentions (`@[actor-id]`) back into `@handle`. */
export async function actorNameMap(): Promise<Map<string, string>> {
  const actors = await team.actors()
  return new Map(actors.map((actor) => [actor.id, actor.handle.split('/').at(-1) ?? actor.handle]))
}

export async function listChannels(userId: string): Promise<ChannelSummary[]> {
  const [{ channels }, { privatePaths, memberOf }] = await Promise.all([team.channels({ limit: 100 }), getPrivateChannelAccess(userId)])
  const known = new Map(channels.map((channel) => [channel.path, channel.threads ?? 0]))
  for (const path of DEFAULT_CHANNELS) if (!known.has(path)) known.set(path, 0)
  for (const path of memberOf) if (!known.has(path)) known.set(path, 0)
  return [...known]
    .filter(([path]) => !privatePaths.has(path) || memberOf.has(path))
    .map(([path, threads]) => ({ path, threads, isPrivate: privatePaths.has(path) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

export async function listThreads(channel: string, viewer: string | null): Promise<ChatThread[]> {
  const [page, names, identities] = await Promise.all([team.threads({ channel, limit: 100 }), actorNameMap(), listExternalAgentIdentities()])
  return page.threads.map(({ message, replies, last }) => ({
    root: toChatMessage(message, names, viewer, identities),
    replies,
    lastReplyAt: last?.createdAt ?? null,
    participants: [...new Set([message, last].filter((m): m is MessageView => m !== null).map(handleOf))],
  }))
}

export async function readThread(id: string, viewer: string | null): Promise<{ root: ChatMessage; replies: ChatMessage[] }> {
  const [thread, names, identities] = await Promise.all([team.thread(id), actorNameMap(), listExternalAgentIdentities()])
  return {
    root: toChatMessage(thread.message, names, viewer, identities),
    replies: thread.replies.filter((reply) => !reply.deleted).map((reply) => toChatMessage(reply, names, viewer, identities)),
  }
}

/**
 * Everyone who has written on the board, plus the built-in agents this viewer may use and every connected
 * external agent (even before its first message). Built-in agents the viewer may not use and the system
 * profile are left out, even if they have written.
 */
export async function listActors(viewer: AgentViewer | null): Promise<WorkspaceActor[]> {
  const [actors, identities] = await Promise.all([team.actors(), listExternalAgentIdentities()])
  const handles = new Set([...actors.map((actor) => actor.handle.split('/').at(-1) ?? actor.handle), ...identities.keys()])
  handles.delete('client')
  handles.delete(SYSTEM_HANDLE)
  for (const handle of Object.keys(AGENTS)) handles.delete(handle)
  const agents: WorkspaceActor[] = agentsFor(viewer).map((agent) => ({ handle: agent.handle, kind: 'agent', name: agent.name, role: agent.role }))
  const others: WorkspaceActor[] = [...handles].map((handle) => {
    const { name, kind, via } = authorOf(handle, identities)
    return { handle, kind, name, ...(via ? { via } : {}) }
  })
  return [...agents, ...others]
}
