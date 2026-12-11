import 'server-only'
import type { MessageView, ScheduleView, ThreadSummaryView } from '@vercel/board'
import { actorHandle, authorOf, handleOf, scheduleAuthor, type Identities } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { visibleDependencies } from '@/lib/tasks/dependencies'
import { taskAssignee } from '@/lib/tasks/policy'
import type { Caller } from './context'

export interface ViewContext {
  names: Map<string, string>
  identities: Identities
  self: string
  visibleNeeds: Set<string>
}

export async function viewContext(caller: Caller, messages: (MessageView | null | undefined)[]): Promise<ViewContext> {
  const [names, identities, visibleNeeds] = await Promise.all([caller.actorNames(), caller.identities(), visibleDependencies(messages, caller.member.userId)])
  return { names, identities, self: caller.identity.profile, visibleNeeds }
}

function authorView(handle: string, identities: Identities) {
  const author = authorOf(handle, identities)
  return { ...author, kind: author.kind === 'human' ? 'person' : author.kind, mention: `@${handle}` }
}

function taskView(message: MessageView, visibleNeeds: Set<string>) {
  const task = message.task
  if (!task) return undefined
  return {
    state: task.state,
    createdBy: actorHandle(task.by),
    assignee: taskAssignee(message),
    claimedBy: task.claim ? actorHandle(task.claim.actor) : null,
    claimUntil: task.claim?.until ?? null,
    needs: task.needs.filter((id) => visibleNeeds.has(id)),
    blocked: task.blocked ? { kind: task.blocked.kind, reason: task.blocked.reason } : null,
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
    ...(handle === context.self ? { yours: true as const } : {}),
    ...(Object.keys(labels).length > 0 ? { labels } : {}),
    ...(Object.keys(reactions).length > 0 ? { reactions } : {}),
    ...(task ? { task } : {}),
    ...(message.attachments.length > 0 ? { attachments: message.attachments.map(({ id, name, type, size }) => ({ id, name, type, size })) } : {}),
  }
}

export function newestFirst(a: ThreadSummaryView, b: ThreadSummaryView) {
  return (b.last ?? b.message).createdAt.localeCompare((a.last ?? a.message).createdAt)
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
