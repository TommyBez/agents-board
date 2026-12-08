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
