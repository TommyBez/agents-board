import 'server-only'
import type { MessageView, ScheduleView, ThreadSummaryView } from '@vercel/board'

import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { authorOf, handleOf, scheduleAuthor } from '@/lib/board/actors'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { latestDecisions } from '@/lib/tasks/decisions'
import type { Decision } from '@/lib/tasks/decisions'
import { dependencyRoots } from '@/lib/tasks/dependencies'
import { stoppedTasks } from '@/lib/tasks/permissions'
import type { TaskRoot } from '@/lib/tasks/permissions'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { stopOf } from '@/lib/tasks/stops'

import type { Caller } from './context'

export interface CompactContext {
  names: Map<string, string>
  identities: Identities
  decisions: ReadonlyMap<string, Decision>
}

export interface ViewContext extends CompactContext {
  access: ChannelAccess
  principal: string
  self: string
  visibleNeeds: Map<string, MessageView>
}

export const compactContext = async (caller: Caller, messages: (MessageView | null | undefined)[]): Promise<CompactContext> => {
  const [names, identities, decisions] = await Promise.all([
    caller.actorNames(),
    caller.identities(),
    latestDecisions(db, caller.space.id, stoppedTasks(messages)),
  ])
  return { names, identities, decisions }
}

export const viewContext = async (caller: Caller, messages: (MessageView | null | undefined)[]): Promise<ViewContext> => {
  const [compact, principal, visibleNeeds] = await Promise.all([
    compactContext(caller, messages),
    boardPrincipal(team),
    dependencyRoots(messages, caller.access),
  ])
  return { ...compact, access: caller.access, principal, self: caller.identity.profile, visibleNeeds }
}

const authorView = (handle: string, identities: Identities) => {
  const author = authorOf(handle, identities)
  return { name: handle, ...author, kind: author.kind === 'human' ? 'person' : author.kind, mention: `@${handle}` }
}

export const stopView = (root: TaskRoot, decisions: CompactContext['decisions']) => {
  const stop = stopOf(root, decisions.get(root.id))
  return stop && { stop: stop.kind, waitsFor: stop.waitsFor }
}

const taskView = (message: MessageView, { visibleNeeds, decisions }: ViewContext) => {
  const task = taskSnapshot(message)
  if (!task) {
    return null
  }
  return {
    state: task.state,
    epoch: task.epoch,
    project: task.project,
    priority: task.priority,
    due: task.due,
    createdBy: task.createdBy,
    assignee: task.assignee,
    claimedBy: task.claimedBy,
    claimUntil: task.claimUntil,
    needs: task.needs.filter((id) => visibleNeeds.has(id)),
    blocked: task.blocked,
    ...stopView(task.root, decisions),
    result: task.result,
    reason: task.reason,
  }
}

export const messageView = (message: MessageView, context: ViewContext) => {
  const handle = handleOf(message)
  const labels = Object.fromEntries(Object.entries(message.labels).filter(([key]) => !key.startsWith('board.')))
  const reactions = Object.fromEntries(
    Object.entries(message.reactions)
      .map(([emoji, actors]) => [emoji, actors.length] as const)
      .filter(([, count]) => count > 0)
  )
  const task = taskView(message, context)
  return {
    id: message.id,
    thread: message.re ?? message.id,
    channel: context.access.at(message.channel).name,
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

export const scheduleView = (schedule: ScheduleView, access: ChannelAccess) => ({
  id: schedule.id,
  channel: access.at(schedule.channel).name,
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
