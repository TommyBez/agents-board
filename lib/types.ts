import type { PeopleResponse } from './mentions'
import type { TaskFields } from './tasks/labels'
import type { TaskCapabilities } from './tasks/policy'
import type { TaskState } from './tasks/state'

export type AuthorKind = 'human' | 'agent' | 'external-agent'

export interface NamedActor {
  handle: string
  name: string
  kind: AuthorKind
  via?: string
}

export interface ChatAuthor extends NamedActor {
  listed: boolean
}

export interface WorkspaceActor extends NamedActor {
  canWrite?: boolean
  role?: string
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
  thinking: NamedActor[]
  revision: number
  deleted: boolean
  attachments: { id: string; name: string; type: string; size: number }[]
  viewerMayEdit: boolean
  viewerMayHandToDev: boolean
  task: { state: TaskState; assignee: ChatAuthor | null; project: string } | null
}

export interface ChatThread {
  root: ChatMessage
  replies: number
  last: ChatMessage | null
}

export interface ChatTask extends TaskFields {
  id: string
  channel: string
  text: string
  state: TaskState
  createdAt: string
  creator: ChatAuthor
  assignee: ChatAuthor | null
  workingBy: ChatAuthor | null
  claimUntil: string | null
  epoch: number
  blocked: { kind: string | null; reason: string } | null
  result: string | null
  reason: string | null
  needs: string[]
  replies: number
  can: TaskCapabilities
}

export interface ChannelSummary {
  path: string
  threads: number
  isPrivate: boolean
}

export interface ChannelMembersView {
  isPrivate: boolean
  owner: string | null
  members: NamedActor[]
  removable: string[]
  viewerMayArchive: boolean
}

export interface Page<T> {
  items: T[]
  next: string | null
}

export interface ThreadData {
  source?: { name: string; href: string }
  root: ChatMessage
  replies: ChatMessage[]
  earlier: boolean
  truncated: boolean
  task: ChatTask | null
  dependencies: { id: string; text: string; state: ChatTask['state']; result: string | null }[]
}

export interface Directory {
  viewer: string
  channels: ChannelSummary[]
  everyone: PeopleResponse
  private: Record<string, PeopleResponse>
}

export interface ActivityPage {
  cursor: string | null
  changed: boolean
}
