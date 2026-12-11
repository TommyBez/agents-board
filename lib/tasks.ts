import 'server-only'
import type { MessageView } from '@vercel/board'
import { team } from './board'
import { listExternalAgentIdentities, authorOf, type ExternalAgentIdentity } from './chat'
import type { ChatTask, TaskState } from './types'

export const ASSIGNEE_LABEL = 'assegnato'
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
): ChatTask | null {
  if (!message.task) return null
  const assignee = message.labels[ASSIGNEE_LABEL] ?? null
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
  }
}

export async function listTasks(channel: string, viewer: string | null): Promise<ChatTask[]> {
  const [{ tasks }, identities] = await Promise.all([team.tasks.list({ channel, state: 'all', latest: true, limit: 100 }), listExternalAgentIdentities()])
  return tasks.map(({ message, replies }) => toChatTask(message, replies, viewer, identities)).filter((task): task is ChatTask => task !== null)
}

export async function readTask(id: string): Promise<ChatTask | null> {
  const [thread, identities] = await Promise.all([team.thread(id), listExternalAgentIdentities()])
  return toChatTask(thread.message, thread.replies.length, null, identities)
}
