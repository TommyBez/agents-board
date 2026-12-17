import type { InboxRow, InboxView } from './inbox/model'
import type { PeopleResponse } from './mentions'
import type { ChannelMembersView, ChannelSummary, ChatMessage, ChatTask, ChatThread, WorkspaceActor } from './types'

declare const payload: unique symbol
export type Key<T> = string & { readonly [payload]?: T }

export interface Page<T> {
  items: T[]
  next: string | null
}

export interface WorkspaceData {
  channels: ChannelSummary[]
  actors: WorkspaceActor[]
}

export interface ThreadData {
  source?: { name: string; href: string }
  root: ChatMessage
  replies: ChatMessage[]
  task: ChatTask | null
  dependencies: { id: string; text: string; state: ChatTask['state']; result: string | null }[]
}

export type ThreadPage = Omit<ThreadData, 'replies'> & Page<ChatMessage>

export interface SearchPage extends Page<{ id: string; channel: string; text: string; author: string; replies: number; at: string }> {
  channelRequired?: boolean
  partial?: boolean
}

export interface TasksPage extends Page<ChatTask> {
  channelRequired?: boolean
}

export interface ActivityPage {
  cursor: string | null
  changed: boolean
}

export interface Schedule {
  id: string
  channel: string
  thread: string | null
  text: string
  next: string
  everyMs: number | null
  files: number
}

const ROUTES = {
  workspace: '/api/workspace',
  channels: '/api/channels/',
  threads: '/api/threads/',
  tasks: '/api/tasks',
  inbox: '/api/inbox',
  follows: '/api/follows',
  schedules: '/api/schedules',
  people: '/api/people',
  search: '/api/search',
  activity: '/api/activity',
  files: '/api/files',
} as const

const query = (params: Record<string, string | undefined>) => {
  const search = String(new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined)))
  return search ? `?${search}` : ''
}

export const workspaceKey: Key<WorkspaceData> = ROUTES.workspace
export const channelKey = (channel: string, after?: string): Key<Page<ChatThread>> =>
  ROUTES.channels + encodeURIComponent(channel) + query({ after })
export const membersKey = (channel: string): Key<ChannelMembersView> => `${channelKey(channel)}/members`
export const typingKey = (channel: string) => `${channelKey(channel)}/typing`
export const threadKey = (id: string, after?: string): Key<ThreadPage> => ROUTES.threads + encodeURIComponent(id) + query({ after })
export const tasksKey = (channel = '', after?: string, project?: string): Key<TasksPage> => ROUTES.tasks + query({ channel, after, project })
export const inboxKey = (view: InboxView, after?: string): Key<Page<InboxRow>> => ROUTES.inbox + query({ view, after })
export const followsKey: Key<string[]> = ROUTES.follows
export const threadFollowKey = (id: string): Key<boolean> => `${ROUTES.follows}/${encodeURIComponent(id)}`
export const schedulesKey: Key<Schedule[]> = ROUTES.schedules
export const peopleKey = (channel: string): Key<PeopleResponse> => ROUTES.people + query({ channel })
export const searchKey = (text: string, channel: string, after?: string): Key<SearchPage> =>
  ROUTES.search + query({ q: text, channel: channel || undefined, after })
export const activityKey = (after: string, space?: string): Key<ActivityPage> => ROUTES.activity + query({ after, space })
export const fileUrl = (message: string, file: string, space?: string) => ROUTES.files + query({ message, file, space })

export const REFRESH = {
  all: Object.values(ROUTES),
  conversations: [ROUTES.channels, ROUTES.threads, ROUTES.tasks, ROUTES.inbox, ROUTES.follows, ROUTES.workspace],
  inbox: [ROUTES.inbox, ROUTES.follows],
  schedules: [ROUTES.schedules],
  workspace: [ROUTES.workspace],
  members: (channel: string) => [membersKey(channel), peopleKey(channel), ROUTES.workspace],
}
