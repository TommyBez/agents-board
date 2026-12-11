import 'server-only'
import type { MessageView } from '@vercel/board'
import { actorNameMap, team } from '@/lib/board'
import { actorHandle, authorOf, handleOf, type Identities } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readableThread } from '@/lib/board/threads'
import { DEV_PROFILE } from '@/lib/agents'
import { THINKING_REACTION } from '@/lib/dev-agent/authority'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import type { SessionMember } from '@/lib/session'
import type { ChatMessage, ChatThread } from '@/lib/types'
import type { ThreadData } from '@/lib/workspace'

function chatMessage(message: MessageView, names: Map<string, string>, viewer: string, identities: Identities): ChatMessage {
  const reactions = []
  const thinking = []
  for (const [emoji, actors] of Object.entries(message.reactions)) {
    let handles = actors.map(actorHandle)
    if (emoji === THINKING_REACTION && handles.includes(DEV_PROFILE)) {
      thinking.push(DEV_PROFILE)
      handles = handles.filter((handle) => handle !== DEV_PROFILE)
    }
    if (handles.length) reactions.push({ emoji, count: handles.length, mine: handles.includes(viewer) })
  }
  return {
    id: message.id,
    channel: message.channel,
    text: mentionsAsHandles(message.text, names),
    re: message.re,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author: authorOf(handleOf(message), identities),
    labels: message.labels,
    thinking,
    reactions,
  }
}

export async function listThreads(channel: string, viewer: string): Promise<ChatThread[]> {
  const [page, names, identities] = await Promise.all([team.threads({ channel, limit: 100 }), actorNameMap(), listExternalAgentIdentities()])
  return page.threads.map(({ message, replies, last }) => ({
    root: chatMessage(message, names, viewer, identities),
    replies,
    lastReplyAt: last?.createdAt ?? null,
    participants: [...new Set(last ? [handleOf(message), handleOf(last)] : [handleOf(message)])],
  }))
}

export async function readThread(id: string, viewer: SessionMember): Promise<ThreadData | null> {
  const thread = await readableThread(id, viewer.userId)
  if (!thread) return null
  const [names, identities] = await Promise.all([actorNameMap(), listExternalAgentIdentities()])
  const render = (message: MessageView) => chatMessage(message, names, viewer.handle, identities)
  return { root: render(thread.message), replies: thread.replies.filter((reply) => !reply.deleted).map(render) }
}
