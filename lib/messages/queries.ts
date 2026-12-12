import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { actorNameMap, team } from '@/lib/board'
import { actorHandle, authorOf, handleOf, type Identities } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { dependencyRoots } from '@/lib/tasks/dependencies'
import { ASSIGNEE_LABEL, currentTask, taskAssignee } from '@/lib/tasks/policy'
import { projectTask } from '@/lib/tasks/queries'
import { readableThread } from '@/lib/board/threads'
import { DEV_PROFILE } from '@/lib/agents'
import { THINKING_REACTION } from '@/lib/dev-agent/authority'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import type { SessionMember } from '@/lib/session'
import type { ChatMessage, ChatThread } from '@/lib/types'
import type { ThreadData } from '@/lib/workspace'

function chatMessage(message: MessageView, names: Map<string, string>, viewer: string, identities: Identities): ChatMessage {
  message = currentTask(message)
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
  const labels = { ...message.labels }
  if (message.task) {
    const assignee = taskAssignee(message)
    if (assignee) labels[ASSIGNEE_LABEL] = assignee
  }
  return {
    id: message.id,
    channel: message.channel,
    text: message.deleted ? '' : mentionsAsHandles(message.text, names),
    deleted: message.deleted,
    revision: message.revision,
    attachments: message.attachments.map(({ id, name, type, size }) => ({ id, name, type, size })),
    re: message.re,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author: authorOf(handleOf(message), identities),
    labels,
    thinking,
    reactions,
  }
}

export async function messageRenderer(viewer: string) {
  const [names, identities] = await Promise.all([actorNameMap(), listExternalAgentIdentities()])
  return (message: MessageView) => chatMessage(message, names, viewer, identities)
}

export function threadSummary({ message, replies, last }: ThreadSummaryView, search: string) {
  const lower = search.toLocaleLowerCase('it')
  const lastText = last && !last.deleted ? mentionsAsHandles(last.text) : ''
  const source = last && lastText.toLocaleLowerCase('it').includes(lower) ? last : message
  const body = source.deleted ? '' : mentionsAsHandles(source.text)
  const position = body.toLocaleLowerCase('it').indexOf(lower)
  const offset = Math.max(0, position - 48)
  return {
    id: message.id,
    channel: message.channel,
    text: (offset ? '…' : '') + body.slice(offset, offset + 320),
    author: handleOf(source),
    replies,
    at: source.createdAt,
  }
}

export async function threadPage(channel: string, viewer: string, before?: string) {
  const [page, render] = await Promise.all([team.threads({ channel, limit: 50, before }), messageRenderer(viewer)])
  const items = page.threads.map(({ message, replies, last }) => ({
    root: render(message),
    replies,
    last: last ? render(last) : null,
    lastReplyAt: last?.createdAt ?? null,
    participants: [...new Set(last ? [handleOf(message), handleOf(last)] : [handleOf(message)])],
  }))
  return { items, older: page.older ?? null }
}

export async function listThreads(channel: string, viewer: string): Promise<ChatThread[]> {
  return (await threadPage(channel, viewer)).items
}

const REPLY_PAGE = 80

export async function readThread(id: string, viewer: SessionMember, after?: string): Promise<ThreadData | null> {
  // A range without "after" returns the tail. One read for short conversations,
  // then start long ones at the root and page forward by Board message ID.
  let thread = await readableThread(id, viewer.userId, { after, limit: REPLY_PAGE + 1 })
  if (!after && thread && thread.replies.length > REPLY_PAGE) {
    thread = await readableThread(thread.message.id, viewer.userId, { after: thread.message.id, limit: REPLY_PAGE + 1 })
  }
  if (!thread) return null
  const [names, identities, visible] = await Promise.all([
    actorNameMap(),
    listExternalAgentIdentities(),
    dependencyRoots([thread.message], viewer.userId),
  ])
  const render = (message: MessageView) => chatMessage(message, names, viewer.handle, identities)
  const { message, replies: raw } = thread
  const page = raw.slice(0, REPLY_PAGE)
  const replies = page.filter((reply) => !reply.deleted)
  return {
    root: render(message),
    nextAfter: raw.length > page.length ? page.at(-1)!.id : null,
    replies: replies.map(render),
    task: projectTask(message, viewer, identities, new Set(visible.keys()), replies.length, replies.at(-1)),
    dependencies: (message.task?.needs ?? []).flatMap((id) => {
      const root = visible.get(id)
      if (!root?.task) return []
      return [{ id, text: mentionsAsHandles(root.text, names).slice(0, 240), state: root.task.state, result: root.task.result }]
    }),
  }
}
