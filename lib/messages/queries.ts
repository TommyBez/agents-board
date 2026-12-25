import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { actorNameMap, team } from '@/lib/board'
import { handleOf } from '@/lib/board/actors'
import { boardPrincipal, profileActor, sameActor } from '@/lib/board/connection'
import { MAX_THREAD_REPLIES, THREAD_WINDOW } from '@/lib/board/limits'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { readableThread } from '@/lib/board/threads'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { knownAuthors } from '@/lib/people'
import { discussionSource } from '@/lib/spaces/discussions'
import { dependencyOutcomes } from '@/lib/tasks/dependencies'
import { mayEditMessage, mayInstructDev } from '@/lib/tasks/policy'
import type { TaskPerson } from '@/lib/tasks/policy'
import { projectTask, taskContext } from '@/lib/tasks/queries'
import type { TaskContext } from '@/lib/tasks/queries'
import { taskSnapshot } from '@/lib/tasks/snapshot'

interface RenderContext extends Pick<TaskContext, 'authorNamed' | 'principal'> {
  names: Map<string, string>
}

export type ChatMessage = ReturnType<typeof chatMessage>

const chatMessage = (message: MessageView, viewer: TaskPerson, { names, authorNamed, principal }: RenderContext) => {
  const me = profileActor(principal, viewer.handle)
  const reactions = Object.entries(message.reactions).map(([emoji, actors]) => ({
    emoji,
    count: actors.length,
    mine: actors.some((actor) => sameActor(actor, me)),
  }))
  const task = taskSnapshot(message)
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
    author: authorNamed(handleOf(message)),
    reactions,
    viewerMayEdit: mayEditMessage(viewer, message, principal),
    viewerMayHandToDev: mayInstructDev(viewer, message, principal),
    task: task && { state: task.state, assignee: task.assignee === null ? null : authorNamed(task.assignee), project: task.project },
  }
}

export const messageRenderer = async (viewer: TaskPerson) => {
  const [names, { authorNamed }, principal] = await Promise.all([actorNameMap(), knownAuthors(viewer), boardPrincipal(team)])
  return (message: MessageView) => chatMessage(message, viewer, { names, authorNamed, principal })
}

export const threadSummary = ({ message, replies, last }: ThreadSummaryView, search: string) => {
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

export type ChatThread = Awaited<ReturnType<typeof threadPage>>['items'][number]

export const threadPage = async (channel: string, viewer: TaskPerson, pages = 1) => {
  const [render, { items: threads, next }] = await Promise.all([
    messageRenderer(viewer),
    collectPages(
      async (before) => {
        const { threads: items, older } = await team.threads({ channel, limit: 50, before })
        return { items, cursor: older }
      },
      { maxPages: pages }
    ),
  ])
  const items = threads.map(({ message, replies, last }) => ({ root: render(message), replies, last: last ? render(last) : null }))
  return { items, next }
}

const THREAD_PAGE = 200

const everyReply = async (root: string): Promise<{ replies: MessageView[]; truncated: boolean }> => {
  const { items, next } = await collectPages(
    async (after = root) => {
      const { replies } = await team.thread(root, { after, limit: THREAD_PAGE + 1 })
      const page = replies.slice(0, THREAD_PAGE)
      return { items: page, cursor: replies.length > THREAD_PAGE ? page.at(-1)?.id : null }
    },
    { maxItems: MAX_THREAD_REPLIES }
  )
  return { replies: items, truncated: Boolean(next) }
}

export type ThreadData = NonNullable<Awaited<ReturnType<typeof readThread>>>

export const readThread = async (
  id: string,
  viewer: TaskPerson,
  access: ChannelAccess,
  { all = false, reveal }: { all?: boolean; reveal?: string } = {}
) => {
  const latest = await readableThread(id, access, { limit: THREAD_WINDOW + 1 })
  if (!latest) {
    return null
  }
  const { message } = latest
  const window = latest.replies.slice(-THREAD_WINDOW)
  const shown = (target: string) => target === message.id || window.some((reply) => reply.id === target)
  const whole = all || !shown(id) || (reveal !== undefined && !shown(reveal))
  const read = whole
    ? { ...(await everyReply(message.id)), earlier: false }
    : { replies: window, truncated: false, earlier: latest.replies.length > THREAD_WINDOW }
  const [names, context, source] = await Promise.all([
    actorNameMap(),
    taskContext(viewer, access, [message]),
    discussionSource(message.id, viewer.userId),
  ])
  const render = (item: MessageView) => chatMessage(item, viewer, { names, ...context })
  const replies = read.replies.filter((reply) => !reply.deleted)
  return {
    root: render(message),
    source,
    replies: replies.map(render),
    earlier: read.earlier,
    truncated: read.truncated,
    task: projectTask(message, context, replies.length),
    dependencies: dependencyOutcomes(message, context.visible, names),
  }
}
