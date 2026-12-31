import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { actorNameMap, team } from '@/lib/board'
import { handleOf, namedAuthors } from '@/lib/board/actors'
import { boardPrincipal, profileActor, sameActor } from '@/lib/board/connection'
import { needsChannel } from '@/lib/board/errors'
import { THREAD_WINDOW } from '@/lib/board/limits'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { scopedBoard } from '@/lib/board/scope'
import { readableThread } from '@/lib/board/threads'
import { mayAddToChannel } from '@/lib/channels/policy'
import type { Channel, ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { actorLabel, nameVia } from '@/lib/mentions'
import { participants } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'
import { decisionHistory, decisionSides, latestDecisions } from '@/lib/tasks/decisions'
import type { Decision } from '@/lib/tasks/decisions'
import { dependencyOutcomes } from '@/lib/tasks/dependencies'
import { isFrozen, isTaskRoot, mayEditMessage, stoppedTasks } from '@/lib/tasks/permissions'
import type { TaskViewer } from '@/lib/tasks/permissions'
import { projectTask, taskContext } from '@/lib/tasks/queries'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { stopOf } from '@/lib/tasks/stops'
import type { ChatAuthor, ChatMessage, ChatThread, Page, ThreadData } from '@/lib/types'

import { searchThreads } from './search'
import type { SearchPage } from './search'

type Reader = Pick<TaskViewer, 'person' | 'agents'>

interface RenderContext {
  preview: boolean
  access: ChannelAccess
  names: Map<string, string>
  author: (handle: string) => ChatAuthor
  principal: string
  decisions: ReadonlyMap<string, Decision>
}

const chatMessage = (message: MessageView, viewer: Reader, context: RenderContext): ChatMessage => {
  const { preview, access, names, author: named, principal, decisions } = context
  const me = profileActor(principal, viewer.person.handle)
  const reactions = Object.entries(message.reactions).map(([emoji, actors]) => ({
    emoji,
    count: actors.length,
    mine: actors.some((actor) => sameActor(actor, me)),
  }))
  const task = taskSnapshot(message)
  const stop = task && stopOf(task.root, decisions.get(message.id))
  const author = named(handleOf(message))
  return {
    id: message.id,
    channel: access.at(message.channel).name,
    text: message.deleted ? '' : mentionsAsHandles(message.text, names),
    deleted: message.deleted,
    revision: message.revision,
    attachments: message.attachments.map(({ id, name, type, size }) => ({ id, name, type, size })),
    re: message.re,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author,
    reactions,
    viewerMayEdit: !preview && mayEditMessage(viewer, message, principal) && !(task && isFrozen(task.root, decisions.get(message.id))),
    task: task && {
      state: task.state,
      stop,
      waitsForYou: !preview && stop?.waitsFor === viewer.person.handle,
      assignee: task.assignee === null ? null : named(task.assignee),
      project: task.project,
    },
  }
}

export const messageRenderer = async ({ member, space, access, agents, preview }: SpaceSession) => {
  const [names, actors, identities, principal] = await Promise.all([
    actorNameMap(),
    participants(space, { agents }),
    listExternalAgentIdentities(space.id),
    boardPrincipal(team),
  ])
  const viewer = { person: member, agents }
  const author = namedAuthors(actors, identities)
  return async (messages: MessageView[]) => {
    const decisions = await latestDecisions(db, space.id, stoppedTasks(messages))
    return (message: MessageView) => chatMessage(message, viewer, { preview, access, names, author, principal, decisions })
  }
}

const threadSummary = (
  { message, replies, last }: ThreadSummaryView,
  search: string,
  { access, author }: Pick<RenderContext, 'access' | 'author'>
) => {
  const lower = search.toLocaleLowerCase('en-GB')
  const lastText = last && !last.deleted ? mentionsAsHandles(last.text) : ''
  const source = last && lastText.toLocaleLowerCase('en-GB').includes(lower) ? last : message
  const body = source.deleted ? '' : mentionsAsHandles(source.text)
  const position = body.toLocaleLowerCase('en-GB').indexOf(lower)
  const offset = Math.max(0, position - 48)
  return {
    id: message.id,
    channel: access.at(message.channel).name,
    text: (offset ? '…' : '') + body.slice(offset, offset + 320),
    author: nameVia(author(handleOf(source))),
    replies,
    at: source.createdAt,
  }
}

const FROM_CHANNEL = 'channel:'

const searchPosition = (cursor?: string) =>
  cursor?.startsWith(FROM_CHANNEL) === true ? { channelsFrom: cursor.slice(FROM_CHANNEL.length) } : { before: cursor }

const SEARCH_LIMIT = 25
const SEARCHED_CHANNELS = 8
const MAX_EMPTY_SEARCH_PAGES = 4

interface SearchScanState {
  cursor?: string
  partial: boolean
  failedChannels: Set<string>
  succeeded: boolean
  remaining: number
}

const failedField = (failedChannels: ReadonlySet<string>) => (failedChannels.size > 0 ? { failedChannels: [...failedChannels] } : {})

const scanSearchPages = async (
  board: ReturnType<typeof scopedBoard>,
  access: ChannelAccess,
  text: string,
  channel: Channel | undefined,
  state: SearchScanState
): Promise<{ threads: ThreadSummaryView[]; next: string | null; partial: boolean; failedChannels: ReadonlySet<string> } | null> => {
  const query = { text, channel: channel?.path, ...searchPosition(state.cursor), limit: SEARCH_LIMIT }
  const page = await searchThreads(board, access, query, SEARCHED_CHANNELS)
  for (const entry of page.failed) {
    state.failedChannels.add(entry.channel)
  }
  if (page.failed.length && !page.searched.length) {
    return state.succeeded ? { threads: [], next: state.cursor ?? null, partial: true, failedChannels: state.failedChannels } : null
  }
  const partial = state.partial || page.partial
  const next = page.older ?? (page.nextChannelsFrom === null ? null : FROM_CHANNEL + page.nextChannelsFrom)
  const sameCursor = next !== null && next === state.cursor
  if (page.threads.length > 0 || next === null || sameCursor || state.remaining <= 1) {
    return { threads: page.threads, next: sameCursor ? null : next, partial, failedChannels: state.failedChannels }
  }
  return await scanSearchPages(board, access, text, channel, {
    cursor: next,
    partial,
    failedChannels: state.failedChannels,
    succeeded: true,
    remaining: state.remaining - 1,
  })
}

export const searchMessages = async (
  { member, space, access }: SpaceSession,
  { text, channel, after }: { text: string; channel?: Channel; after?: string }
): Promise<SearchPage | null> => {
  try {
    const board = scopedBoard(access, member.handle, false, channel?.path)
    const [scanned, identities] = await Promise.all([
      scanSearchPages(board, access, text, channel, {
        cursor: after,
        partial: false,
        failedChannels: new Set(),
        succeeded: false,
        remaining: MAX_EMPTY_SEARCH_PAGES,
      }),
      listExternalAgentIdentities(space.id),
    ])
    if (!scanned) {
      return null
    }
    const author = namedAuthors([], identities)
    return {
      items: scanned.threads.map((item) => threadSummary(item, text, { access, author })),
      next: scanned.next,
      partial: scanned.partial,
      ...failedField(scanned.failedChannels),
    }
  } catch (error) {
    if (needsChannel(error)) {
      return { items: [], next: null, channelRequired: true }
    }
    throw error
  }
}

export const threadPage = async (session: SpaceSession, { path }: Channel, pages = 1): Promise<Page<ChatThread>> => {
  const [rendererOf, { items: threads, next }] = await Promise.all([
    messageRenderer(session),
    collectPages(
      async (before) => {
        const { threads: items, older } = await team.threads({ channel: path, limit: 50, before })
        return { items, cursor: older }
      },
      { maxPages: pages }
    ),
  ])
  const render = await rendererOf(threads.map(({ message }) => message))
  const items = threads.map(({ message, replies, last }) => ({ root: render(message), replies, last: last ? render(last) : null }))
  return { items, next }
}

const THREAD_PAGE = 200

interface ReadOptions {
  replies?: number
  all?: boolean
  reveal?: string
}

const everyReply = async (root: string) => {
  const { items } = await collectPages(async (after = root) => {
    const { replies } = await team.thread(root, { after, limit: THREAD_PAGE + 1 })
    const page = replies.slice(0, THREAD_PAGE)
    return { items: page, cursor: replies.length > THREAD_PAGE ? page.at(-1)?.id : null }
  })
  return items
}

const threadDecisions = async (
  session: SpaceSession,
  channel: string,
  can: { ask: boolean; stopped: boolean } | undefined,
  history: Decision[],
  askedBy: string | null
) => {
  const canManageAccess = !session.preview && session.space.manager
  const canAddToChannel =
    !session.preview && session.access.at(channel).isPrivate && mayAddToChannel({ side: session.space.side, isMember: true })
  const loadSides = can !== undefined && (can.ask || (can.stopped && (canManageAccess || canAddToChannel)))
  return {
    client: session.space.name,
    history,
    sides: loadSides ? await decisionSides(db, session.space.id, channel) : [],
    askedBy,
    canAddToChannel,
    canManageAccess,
  }
}

export const readThread = async (
  session: SpaceSession,
  id: string,
  { all = false, reveal, replies: depth = 1 }: ReadOptions = {}
): Promise<ThreadData | null> => {
  const { space } = session
  const requested = THREAD_WINDOW * depth
  const pageSize = Math.min(requested + 1, 500)
  const latest = await readableThread(id, session.access, { limit: pageSize })
  if (!latest) {
    return null
  }
  const { message } = latest
  const window = latest.replies.slice(-requested)
  const shown = (target: string) => target === message.id || window.some((reply) => reply.id === target)
  const whole = all || !shown(id) || (reveal !== undefined && !shown(reveal))
  const historyView = (whole || requested >= pageSize) && latest.replies.length === pageSize ? await everyReply(message.id) : latest.replies
  const limit = whole ? historyView.length : requested
  const read = { replies: historyView.slice(-limit), earlier: historyView.length > limit }
  const [names, context, history] = await Promise.all([
    actorNameMap(),
    taskContext(session, [message]),
    message.task ? decisionHistory(db, space.id, message.id) : [],
  ])
  const render = (item: MessageView) => chatMessage(item, context.viewer, { names, ...context })
  const replies = read.replies.filter((reply) => !reply.deleted)
  const task = projectTask(message, context, replies.length)
  const stopOn = (dependency: string) => {
    const needed = context.visible.get(dependency)
    return needed && isTaskRoot(needed) ? stopOf(needed, context.decisions.get(dependency)) : null
  }
  const askedBy = history.length ? actorLabel(context.author(history[0].requestedBy)) : null
  return {
    root: render(message),
    replies: replies.map(render),
    earlier: read.earlier,

    task,
    decisions: await threadDecisions(session, message.channel, task?.can, history, askedBy),
    dependencies: dependencyOutcomes(message, context.visible, names).map((outcome) => ({ ...outcome, stop: stopOn(outcome.id) })),
  }
}
