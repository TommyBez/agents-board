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
