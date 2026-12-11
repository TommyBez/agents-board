import type { TaskState } from './tasks/policy'

export type AuthorKind = 'human' | 'agent' | 'external-agent'

export interface ChatAuthor {
  handle: string
  name: string
  kind: AuthorKind
  via?: string
}

export interface WorkspaceActor {
  handle: string
  kind: AuthorKind
  name?: string
  role?: string
  via?: string
}

export interface ChatMessage {
  id: string
  channel: string
  text: string
  re: string | null
  createdAt: string
  editedAt: string | null
  author: ChatAuthor
  reactions: { emoji: string; count: number; mine: boolean }[]
  labels: Record<string, string>
  thinking: string[]
}

export interface ChatThread {
  root: ChatMessage
  replies: number
  lastReplyAt: string | null
  participants: string[]
}

export interface ChatTask {
  id: string
  channel: string
  text: string
  state: TaskState
  createdAt: string
  createdBy: string
  creator: ChatAuthor
  assignee: ChatAuthor | null
  workingBy: ChatAuthor | null
  result: string | null
  reason: string | null
  needs: string[]
  replies: number
  viewerIsCreator: boolean
  viewerMayManage: boolean
}

export interface ChannelSummary {
  path: string
  threads: number
  isPrivate: boolean
}

export interface ChannelMembersView {
  isPrivate: boolean
  owner: string | null
  members: string[]
  viewerIsOwner: boolean
}
