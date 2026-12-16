import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { actorNameMap, team } from '@/lib/board'
import { authorOf, handleOf } from '@/lib/board/actors'
import { boardPrincipal, profileActor, sameActor } from '@/lib/board/connection'
import type { Identities } from '@/lib/external-agents'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { mayEditMessage, mayInstructDev } from '@/lib/tasks/policy'
import { projectTask, taskContext } from '@/lib/tasks/queries'
import { dependencyOutcomes, DEPENDENCY_PREVIEW } from '@/lib/tasks/dependencies'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { discussionSource } from '@/lib/spaces/work'
import { DEV_PROFILE, isDevActorId } from '@/lib/agents'
import { THINKING_REACTION } from '@/lib/dev-agent/identity'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { SessionMember } from '@/lib/session'
import type { ChatMessage } from '@/lib/types'
import type { ThreadData, ThreadPage } from '@/lib/workspace'

export interface Reader {
  handle: string
  isAdmin: boolean
}

interface RenderContext {
  names: Map<string, string>
  identities: Identities
  principal: string
}

function chatMessage(message: MessageView, viewer: Reader, { names, identities, principal }: RenderContext): ChatMessage {
  const me = profileActor(principal, viewer.handle)
  const reactions = []
  const thinking = []
  for (const [emoji, actors] of Object.entries(message.reactions)) {
    const dev = emoji === THINKING_REACTION && actors.some(isDevActorId)
    if (dev) thinking.push(DEV_PROFILE)
    const shown = dev ? actors.filter((actor) => !isDevActorId(actor)) : actors
    if (shown.length) reactions.push({ emoji, count: shown.length, mine: shown.some((actor) => sameActor(actor, me)) })
  }
  const task = taskSnapshot(message)
  const author = authorOf(handleOf(message), identities)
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
    author,
    thinking,
    reactions,
    viewerMayEdit: mayEditMessage(viewer, message, principal),
    viewerMayHandToDev: mayInstructDev(viewer, message, principal),
    task: task && { state: task.state, assignee: task.assignee, project: task.project },
  }
}

export async function messageRenderer(viewer: Reader) {
  const [names, identities, principal] = await Promise.all([actorNameMap(), listExternalAgentIdentities(), boardPrincipal(team)])
  return (message: MessageView) => chatMessage(message, viewer, { names, identities, principal })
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

export async function threadPage(channel: string, viewer: Reader, before?: string): Promise<ThreadPage> {
  const [page, render] = await Promise.all([team.threads({ channel, limit: 50, before }), messageRenderer(viewer)])
  const items = page.threads.map(({ message, replies, last }) => ({ root: render(message), replies, last: last ? render(last) : null }))
  return { items, older: page.older ?? null }
}

const REPLY_PAGE = 80

export async function readThread(id: string, viewer: SessionMember, after?: string): Promise<ThreadData | null> {
  const access = await channelAccess(pool, viewer.userId)
  let thread = await readableThread(id, access, { after, limit: REPLY_PAGE + 1 })
  if (!after && thread && thread.replies.length > REPLY_PAGE) {
    thread = await readableThread(thread.message.id, access, { after: thread.message.id, limit: REPLY_PAGE + 1 })
  }
  if (!thread) return null
  const [names, context, source] = await Promise.all([
    actorNameMap(),
    taskContext(viewer, access, [thread.message]),
    discussionSource(thread.message.id, viewer.userId),
  ])
  const render = (message: MessageView) => chatMessage(message, viewer, { names, ...context })
  const { message, replies: raw } = thread
  const page = raw.slice(0, REPLY_PAGE)
  const replies = page.filter((reply) => !reply.deleted)
  return {
    root: render(message),
    source,
    nextAfter: raw.length > page.length ? page.at(-1)!.id : null,
    replies: replies.map(render),
    task: projectTask(message, context, replies.length),
    dependencies: dependencyOutcomes(message, context.visible).map((task) => ({
      id: task.id,
      text: mentionsAsHandles(task.root.text, names).slice(0, DEPENDENCY_PREVIEW),
      state: task.state,
      result: task.result,
    })),
  }
}
