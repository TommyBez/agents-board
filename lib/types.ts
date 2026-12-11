export type AuthorKind = 'human' | 'agent' | 'external-agent'

export interface ChatAuthor {
  handle: string
  name: string
  kind: AuthorKind
  /** For an external agent: the handle of the person it acts for, shown as "<name> via @<via>". */
  via?: string
  /** A built-in agent of an earlier version: its old messages stay, it does not answer any more. */
  retired?: boolean
}

/** Someone who can appear in a list: a person, a built-in agent the viewer may use, or an external agent. */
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

export type TaskState = 'waiting' | 'ready' | 'claimed' | 'blocked' | 'completed' | 'failed' | 'canceled'

export interface ChatTask {
  id: string
  channel: string
  text: string
  state: TaskState
  createdAt: string
  /** The creator's Board handle (an external agent's is "<agent>--<person>"). */
  createdBy: string
  creator: ChatAuthor
  assignee: ChatAuthor | null
  workingBy: ChatAuthor | null
  result: string | null
  reason: string | null
  needs: string[]
  replies: number
  viewerIsCreator: boolean
  /** False for the built-in dev agent's tasks unless the viewer is the administrator: no actions are offered. */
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
