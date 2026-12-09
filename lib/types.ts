export type AuthorKind = 'human' | 'agent' | 'external-agent'

export interface ChatMessage {
  id: string
  channel: string
  text: string
  re: string | null
  createdAt: string
  editedAt: string | null
  author: { handle: string; name: string; kind: AuthorKind }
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

export type TaskState = 'waiting' | 'ready' | 'claimed' | 'blocked' | 'completed' | 'failed' | 'canceled'

export interface ChatTask {
  id: string
  channel: string
  text: string
  state: TaskState
  createdAt: string
  createdBy: string
  assignee: { handle: string; kind: AuthorKind } | null
  workingBy: string | null
  result: string | null
  reason: string | null
  needs: string[]
  replies: number
  viewerIsCreator: boolean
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
