import type { PeopleResponse } from './mentions'
import type { Side } from './spaces/identity'
import type { Decision, DecisionSide } from './tasks/decisions'
import type { ExpectedResult } from './tasks/expected-result'
import type { TaskFields } from './tasks/labels'
import type { TaskPermissions } from './tasks/permissions'
import type { TaskState } from './tasks/state'
import type { Stop } from './tasks/stops'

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
  revision: number
  deleted: boolean
  attachments: { id: string; name: string; type: string; size: number }[]
  viewerMayEdit: boolean
  task: { state: TaskState; stop: Stop | null; waitsForYou: boolean; assignee: ChatAuthor | null; project: string } | null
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
  blocked: { reason: string } | null
  stop: Stop | null
  expected: ExpectedResult | null
  result: string | null
  reason: string | null
  needs: string[]
  replies: number
  waitsForYou: boolean
  can: TaskPermissions
}

export interface ChannelSummary {
  name: string
  isPrivate: boolean
  audience: string
}

export interface ChannelMember extends NamedActor {
  side: Side
}

export interface ChannelMembersView {
  isPrivate: boolean
  owner: string | null
  members: ChannelMember[]
  removable: string[]
  viewerMayAdd: boolean
  viewerMayArchive: boolean
}

export interface Page<T> {
  items: T[]
  next: string | null
}

export interface ThreadDecisions {
  client: string
  history: Decision[]
  sides: DecisionSide[]
  askedBy: string | null
  canAddToChannel: boolean
  canManageAccess: boolean
}

export interface ThreadData {
  root: ChatMessage
  replies: ChatMessage[]
  earlier: boolean

  task: ChatTask | null
  decisions: ThreadDecisions
  dependencies: { id: string; text: string; state: ChatTask['state']; result: string | null; stop: Stop | null }[]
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
