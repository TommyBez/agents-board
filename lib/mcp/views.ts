import 'server-only'
import type { MessageView, ScheduleView, ThreadSummaryView } from '@vercel/board'
import { team } from '@/lib/board'
import { authorOf, handleOf, scheduleAuthor } from '@/lib/board/actors'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import type { Identities } from '@/lib/external-agents'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { dependencyRoots } from '@/lib/tasks/dependencies'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import type { Caller } from './context'

export interface ViewContext {
  names: Map<string, string>
  identities: Identities
  /** The app's Board principal, which decides authorship and who may hand a task to Dev. */
  principal: string
  self: string
  visibleNeeds: Map<string, MessageView>
}

export async function viewContext(caller: Caller, messages: (MessageView | null | undefined)[]): Promise<ViewContext> {
  const [names, identities, principal, visibleNeeds] = await Promise.all([
    caller.actorNames(),
    caller.identities(),
    boardPrincipal(team),
    dependencyRoots(messages, caller.access),
  ])
  return { names, identities, principal, self: caller.identity.profile, visibleNeeds }
}

function authorView(handle: string, identities: Identities) {
  const author = authorOf(handle, identities)
  return { ...author, kind: author.kind === 'human' ? 'person' : author.kind, mention: `@${handle}` }
}

function taskView(message: MessageView, visibleNeeds: Map<string, MessageView>) {
  const task = taskSnapshot(message)
  if (!task) return undefined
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
    result: task.result,
    reason: task.reason,
  }
}

export function messageView(message: MessageView, context: ViewContext) {
  const handle = handleOf(message)
  const labels = Object.fromEntries(Object.entries(message.labels).filter(([key]) => !key.startsWith('board.')))
  const reactions = Object.fromEntries(Object.entries(message.reactions).map(([emoji, actors]) => [emoji, actors.length] as const).filter(([, count]) => count > 0))
  const task = taskView(message, context.visibleNeeds)
  return {
    id: message.id,
    thread: message.re ?? message.id,
    channel: message.channel,
    author: authorView(handle, context.identities),
    text: message.deleted ? '' : mentionsAsHandles(message.text, context.names),
    createdAt: message.createdAt,
    ...(message.editedAt ? { editedAt: message.editedAt } : {}),
    revision: message.revision,
    ...(isProfileAuthor(message.by, context.principal, context.self) ? { yours: true as const } : {}),
    ...(Object.keys(labels).length > 0 ? { labels } : {}),
    ...(Object.keys(reactions).length > 0 ? { reactions } : {}),
    ...(task ? { task } : {}),
    ...(message.attachments.length > 0 ? { attachments: message.attachments.map(({ id, name, type, size }) => ({ id, name, type, size })) } : {}),
  }
}

export function threadSummaryView(summary: ThreadSummaryView, context: ViewContext) {
  return { root: messageView(summary.message, context), replies: summary.replies, lastReply: summary.last ? messageView(summary.last, context) : null }
}

export function scheduleView(schedule: ScheduleView) {
  return {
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
  }
}
