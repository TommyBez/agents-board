import 'server-only'
import type { MessageView, ScheduleView, ThreadSummaryView } from '@vercel/board'

import type { Identities } from '@/lib/agents'
import { actorNameMap, team } from '@/lib/board'
import { authorOf, handleOf, scheduleAuthor } from '@/lib/board/actors'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { dependencyRoots } from '@/lib/tasks/dependencies'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from './context'

export type ViewContext = Awaited<ReturnType<typeof viewContext>>

export const viewContext = async (caller: Caller, messages: (MessageView | null | undefined)[]) => {
  const [names, identities, principal, visibleNeeds] = await Promise.all([
    caller.shared ? new Map<string, string>() : actorNameMap(),
    caller.identities(),
    boardPrincipal(team),
    dependencyRoots(messages, caller.access),
  ])
  return { names, identities, principal, self: caller.profile, visibleNeeds }
}

const authorView = (handle: string, identities: Identities) => {
  const author = authorOf(handle, identities)
  return { name: handle, ...author, kind: author.kind === 'human' ? 'person' : author.kind, mention: `@${handle}` }
}

const taskView = (message: MessageView, visibleNeeds: Map<string, MessageView>) => {
  const snapshot = taskSnapshot(message)
  if (!snapshot) {
    return null
  }
  const { root, id, channel, ...task } = snapshot
  return { ...task, needs: task.needs.filter((need) => visibleNeeds.has(need)) }
}

export const messageView = (message: MessageView, context: ViewContext) => {
  const handle = handleOf(message)
  const labels = Object.fromEntries(Object.entries(message.labels).filter(([key]) => !key.startsWith('board.')))
  const reactions = Object.fromEntries(
    Object.entries(message.reactions)
      .map(([emoji, actors]) => [emoji, actors.length] as const)
      .filter(([, count]) => count > 0)
  )
  const task = taskView(message, context.visibleNeeds)
  return {
    id: message.id,
    thread: message.re ?? message.id,
    channel: message.channel,
    author: authorView(handle, context.identities),
    text: message.deleted ? '' : mentionsAsHandles(message.text, context.names),
    createdAt: message.createdAt,
    ...(message.editedAt === null ? {} : { editedAt: message.editedAt }),
    revision: message.revision,
    ...(isProfileAuthor(message.by, context.principal, context.self) ? { yours: true as const } : {}),
    ...(Object.keys(labels).length > 0 ? { labels } : {}),
    ...(Object.keys(reactions).length > 0 ? { reactions } : {}),
    ...(task ? { task } : {}),
    ...(message.attachments.length > 0
      ? { attachments: message.attachments.map(({ id, name, type, size }) => ({ id, name, type, size })) }
      : {}),
  }
}

export const threadSummaryView = (summary: ThreadSummaryView, context: ViewContext) => ({
  root: messageView(summary.message, context),
  replies: summary.replies,
  lastReply: summary.last ? messageView(summary.last, context) : null,
})

export const scheduleView = (schedule: ScheduleView) => ({
  id: schedule.id,
  channel: schedule.channel,
  thread: schedule.re,
  text: mentionsAsHandles(schedule.text),
  state: schedule.state,
  next: schedule.next,
  every: schedule.every,
  until: schedule.until,
  times: schedule.times,
  sent: schedule.sent,
  by: scheduleAuthor(schedule),
})
