import type { TaskFields } from './tasks/fields'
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
  canWrite?: boolean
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
  revision: number
  deleted: boolean
  attachments: { id: string; name: string; type: string; size: number }[]
}

export interface ChatThread {
  root: ChatMessage
  replies: number
  lastReplyAt: string | null
  participants: string[]
  last: ChatMessage | null
}

export interface ChatTask extends TaskFields {
  id: string
  channel: string
  text: string
  state: TaskState
  createdAt: string
  createdBy: string
  creator: ChatAuthor
  assignee: ChatAuthor | null
  workingBy: ChatAuthor | null
  claimUntil: string | null
  epoch: number
  blocked: { kind: string | null; reason: string } | null
  viewerOwnsClaim: boolean
  viewerMayClaim: boolean
  viewerCanDecide: boolean
  labels: Record<string, string>
  updatedAt: string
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
