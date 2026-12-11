import 'server-only'
import type { MessageView } from '@vercel/board'
import { team } from './board'
import { listExternalAgentIdentities, authorOf, type ExternalAgentIdentity } from './chat'
import type { ChatTask, TaskState } from './types'
import { ASSIGNEE_LABEL, DEV_PROFILE, isDevActorId, isDevTask } from './dev-agent/authority'

export { ASSIGNEE_LABEL }
export const FINISHED_STATES: ReadonlySet<TaskState> = new Set(['completed', 'failed', 'canceled'])

export function actorHandle(actor: string): string {
  return actor.split(/[:+/]/).at(-1) ?? actor
}

function needIds(needs: unknown): string[] {
  if (!Array.isArray(needs)) return []
  return needs
    .map((need) => (typeof need === 'string' ? need : typeof need === 'object' && need && 'id' in need ? String(need.id) : null))
    .filter((id): id is string => id !== null)
}

export function toChatTask(
  message: MessageView,
  replies: number,
  viewer: string | null,
  identities: Map<string, ExternalAgentIdentity> = new Map(),
  viewerIsAdmin = false,
): ChatTask | null {
  if (!message.task) return null
  // Board's native assignment reserves Dev's tasks; the label shows everyone else's.
  const assignee = isDevActorId(message.task.for) ? DEV_PROFILE : (message.labels[ASSIGNEE_LABEL] ?? null)
  const createdBy = message.author?.handle?.split('/').at(-1) ?? actorHandle(message.task.by)
  return {
    id: message.id,
    channel: message.channel,
    text: message.text.replace(/@\[([^\]]+)\]/g, (_, id: string) => `@${actorHandle(id)}`),
    state: message.task.state as TaskState,
    createdAt: message.createdAt,
    createdBy,
    creator: authorOf(createdBy, identities),
    assignee: assignee ? authorOf(assignee, identities) : null,
    workingBy: message.task.claim ? authorOf(actorHandle(message.task.claim.actor), identities) : null,
    result: message.task.result,
    reason: message.task.reason,
    needs: needIds(message.task.needs),
    replies,
    viewerIsCreator: viewer !== null && createdBy === viewer,
    // Dev's tasks are the administrator's alone (the actions refuse everyone else too).
    viewerMayManage: viewerIsAdmin || !isDevTask(message),
  }
}

export async function listTasks(channel: string, viewer: { handle: string; isAdmin: boolean } | null): Promise<ChatTask[]> {
  const [{ tasks }, identities] = await Promise.all([team.tasks.list({ channel, state: 'all', latest: true, limit: 100 }), listExternalAgentIdentities()])
  return tasks
    .map(({ message, replies }) => toChatTask(message, replies, viewer?.handle ?? null, identities, viewer?.isAdmin ?? false))
    .filter((task): task is ChatTask => task !== null)
}

export async function readTask(id: string): Promise<ChatTask | null> {
  const [thread, identities] = await Promise.all([team.thread(id), listExternalAgentIdentities()])
  return toChatTask(thread.message, thread.replies.length, null, identities)
}
