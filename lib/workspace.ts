import type { ChannelSummary, ChatMessage, WorkspaceActor } from './types'

export interface WorkspaceData {
  channels: ChannelSummary[]
  actors: WorkspaceActor[]
}

export interface ThreadData {
  root: ChatMessage
  replies: ChatMessage[]
}

export const workspaceKey = '/api/workspace'
export const channelKey = (channel: string) => `/api/channels/${encodeURIComponent(channel)}`
export const membersKey = (channel: string) => `${channelKey(channel)}/members`
export const tasksKey = (channel: string) => `${channelKey(channel)}/tasks`
export const peopleKey = (channel: string) => `/api/people?channel=${encodeURIComponent(channel)}`
export const threadKey = (id: string) => `/api/threads/${encodeURIComponent(id)}`
