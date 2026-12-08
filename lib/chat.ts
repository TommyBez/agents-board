import 'server-only'
import type { MessageView } from '@vercel/board'
import { team, DEFAULT_CHANNELS } from './board'
import { AGENTS, EXTERNAL_AGENT_HANDLES } from './agents'
import { getSessionUser } from './session'
import { getPrivateChannelAccess } from './channel-access'
import type { AuthorKind, ChannelSummary, ChatMessage, ChatThread } from './types'

export async function getViewer(): Promise<string | null> {
  return (await getSessionUser())?.handle ?? null
}

export function isValidHandle(handle: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{1,23}$/.test(handle) && !(handle in AGENTS) && !EXTERNAL_AGENT_HANDLES.has(handle)
}

function authorKind(handle: string): AuthorKind {
  if (handle in AGENTS) return 'agent'
  if (EXTERNAL_AGENT_HANDLES.has(handle)) return 'external-agent'
  return 'human'
}

function actorIs(actor: string, handle: string): boolean {
  return actor.endsWith(`:${handle}`) || actor.endsWith(`+${handle}`) || actor.endsWith(`/${handle}`)
}

function isAgentActor(actor: string): boolean {
  return Object.keys(AGENTS).some((agent) => actorIs(actor, agent))
}

function handleOf(message: MessageView): string {
  const profile = message.by.profile ?? message.by.actor.split(':').at(-1) ?? 'sconosciuto'
  return message.author?.handle?.split('/').at(-1) ?? profile
}

export function toChatMessage(message: MessageView, actorNames: Map<string, string>, viewer: string | null): ChatMessage {
  const handle = handleOf(message)
  const text = message.text.replace(/@\[([^\]]+)\]/g, (_, id: string) => `@${actorNames.get(id) ?? id.split(':').at(-1)}`)
  return {
    id: message.id,
    channel: message.channel,
    text,
    re: message.re,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author: { handle, name: AGENTS[handle]?.name ?? handle, kind: authorKind(handle) },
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

async function actorNameMap(): Promise<Map<string, string>> {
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
  const [page, names] = await Promise.all([team.threads({ channel, limit: 100 }), actorNameMap()])
  return page.threads.map(({ message, replies, last }) => ({
    root: toChatMessage(message, names, viewer),
    replies,
    lastReplyAt: last?.createdAt ?? null,
    participants: [...new Set([message, last].filter((m): m is MessageView => m !== null).map(handleOf))],
  }))
}

export async function readThread(id: string, viewer: string | null): Promise<{ root: ChatMessage; replies: ChatMessage[] }> {
  const [thread, names] = await Promise.all([team.thread(id), actorNameMap()])
  return {
    root: toChatMessage(thread.message, names, viewer),
    replies: thread.replies.filter((reply) => !reply.deleted).map((reply) => toChatMessage(reply, names, viewer)),
  }
}

export async function listActors(): Promise<{ handle: string; kind: AuthorKind }[]> {
  const actors = await team.actors()
  const handles = new Set(actors.map((actor) => actor.handle.split('/').at(-1) ?? actor.handle))
  handles.delete('client')
  for (const handle of Object.keys(AGENTS)) handles.add(handle)
  return [...handles].map((handle) => ({ handle, kind: authorKind(handle) }))
}
