import { HOME_PATH } from './channels/policy'
import type { ChannelSummary, ChatMessage, ChatTask, ChatThread, WorkspaceActor } from './types'

export interface WorkspaceData {
  channels: ChannelSummary[]
  actors: WorkspaceActor[]
}

export interface ThreadData {
  root: ChatMessage
  replies: ChatMessage[]
  nextAfter: string | null
  task: ChatTask | null
  dependencies: { id: string; text: string; state: ChatTask['state']; result: string | null }[]
}

export interface ThreadPage {
  items: ChatThread[]
  older: string | null
}

export interface SearchPage {
  items: { id: string; channel: string; text: string; author: string; replies: number; at: string }[]
  older: string | null
  channelRequired?: boolean
  partial?: boolean
  nextChannelsFrom?: string | null
}

export interface TasksPage {
  items: ChatTask[]
  next: string | null
  channelRequired?: boolean
}

export const inboxKey = (view: string, before?: string) => `/api/inbox?view=${encodeURIComponent(view)}${before ? `&before=${encodeURIComponent(before)}` : ''}`
export const taskPageKey = (channel = '', after?: string, project?: string) =>
  `/api/tasks?channel=${encodeURIComponent(channel)}${after ? `&after=${encodeURIComponent(after)}` : ''}${project ? `&project=${encodeURIComponent(project)}` : ''}`
export const projectPath = (name: string) => `${HOME_PATH}?vista=progetti&progetto=${encodeURIComponent(name)}`
export const workspaceKey = '/api/workspace'
export const channelKey = (channel: string) => `/api/channels/${encodeURIComponent(channel)}`
export const streamKey = (channel: string, before?: string) => `${channelKey(channel)}?page=1${before ? `&before=${encodeURIComponent(before)}` : ''}`
export const membersKey = (channel: string) => `${channelKey(channel)}/members`
export const tasksKey = (channel: string) => `${channelKey(channel)}/tasks`
export const peopleKey = (channel: string) => `/api/people?channel=${encodeURIComponent(channel)}`
export const threadKey = (id: string, after?: string) => `/api/threads/${encodeURIComponent(id)}${after ? `?after=${encodeURIComponent(after)}` : ''}`
