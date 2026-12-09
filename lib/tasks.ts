import 'server-only'
import type { MessageView } from '@vercel/board'
import { team } from './board'
import { AGENTS, EXTERNAL_AGENT_HANDLES } from './agents'
import type { AuthorKind, ChatTask, TaskState } from './types'

export const ASSIGNEE_LABEL = 'assegnato'
export const FINISHED_STATES: ReadonlySet<TaskState> = new Set(['completed', 'failed', 'canceled'])

export function actorHandle(actor: string): string {
  return actor.split(/[:+/]/).at(-1) ?? actor
}

function kindOf(handle: string): AuthorKind {
  if (handle in AGENTS) return 'agent'
  if (EXTERNAL_AGENT_HANDLES.has(handle)) return 'external-agent'
  return 'human'
}

function needIds(needs: unknown): string[] {
  if (!Array.isArray(needs)) return []
  return needs
    .map((need) => (typeof need === 'string' ? need : typeof need === 'object' && need && 'id' in need ? String(need.id) : null))
    .filter((id): id is string => id !== null)
}

export function toChatTask(message: MessageView, replies: number, viewer: string | null): ChatTask | null {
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
    assignee: assignee ? { handle: assignee, kind: kindOf(assignee) } : null,
    workingBy: message.task.claim ? actorHandle(message.task.claim.actor) : null,
    result: message.task.result,
    reason: message.task.reason,
    needs: needIds(message.task.needs),
    replies,
    viewerIsCreator: viewer !== null && createdBy === viewer,
  }
}

export async function listTasks(channel: string, viewer: string | null): Promise<ChatTask[]> {
  const { tasks } = await team.tasks.list({ channel, state: 'all', latest: true, limit: 100 })
  return tasks.map(({ message, replies }) => toChatTask(message, replies, viewer)).filter((task): task is ChatTask => task !== null)
}

export async function readTask(id: string): Promise<ChatTask | null> {
  const thread = await team.thread(id)
  return toChatTask(thread.message, thread.replies.length, null)
}
