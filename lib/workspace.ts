import type { ChannelSummary, ChatMessage, ChatTask, ChatThread, WorkspaceActor } from './types'

// The web app's API: one path builder per route and the response its handler is declared to return.

export interface WorkspaceData {
  channels: ChannelSummary[]
  actors: WorkspaceActor[]
}

export interface ThreadData {
  root: ChatMessage
  replies: ChatMessage[]
  nextAfter: string | null
  task: ChatTask | null
  dependencies: { id: string; text: string; state: ChatTask['state']; result: string | null }[]
}

export interface ThreadPage {
  items: ChatThread[]
  older: string | null
}

export interface SearchPage {
  items: { id: string; channel: string; text: string; author: string; replies: number; at: string }[]
  older: string | null
  channelRequired?: boolean
  partial?: boolean
  nextChannelsFrom?: string | null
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
  /** Board's interval in milliseconds. */
  every: number | null
  files: number
}

export interface TasksPage {
  items: ChatTask[]
  next: string | null
  channelRequired?: boolean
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

/** WorkspaceData */
export const workspaceKey = ROUTES.workspace
/** ThreadPage */
export const channelKey = (channel: string, before?: string) => ROUTES.channels + encodeURIComponent(channel) + query({ before })
/** ChannelMembersView */
export const membersKey = (channel: string) => `${channelKey(channel)}/members`
/** An event stream of LiveStatus[]; POST signals typing. */
export const typingKey = (channel: string) => `${channelKey(channel)}/typing`
/** ThreadData */
export const threadKey = (id: string, after?: string) => ROUTES.threads + encodeURIComponent(id) + query({ after })
/** TasksPage */
export const tasksKey = (channel = '', after?: string, project?: string) => ROUTES.tasks + query({ channel, after, project })
/** InboxData */
export const inboxKey = (view: string, before?: string) => ROUTES.inbox + query({ view, before })
/** string[]: the channels the viewer follows. */
export const followsKey = ROUTES.follows
/** boolean: whether the viewer follows this thread. */
export const threadFollowKey = (id: string) => `${ROUTES.follows}/${encodeURIComponent(id)}`
/** Schedule[] */
export const schedulesKey = ROUTES.schedules
/** PeopleResponse */
export const peopleKey = (channel: string) => ROUTES.people + query({ channel })
/** ActivityPage */
export const activityKey = (after: string) => ROUTES.activity + query({ after })
/** The attachment's bytes. */
export const fileUrl = (message: string, file: string) => ROUTES.files + query({ message, file })

/** SearchPage. A cursor pages older threads in the scope, then the next channels. */
export const searchKey = (text: string, channel: string, cursor?: string) =>
  ROUTES.search +
  query({
    q: text,
    channel: channel || undefined,
    before: cursor?.startsWith('b:') ? cursor.slice(2) : undefined,
    channelsFrom: cursor?.startsWith('c:') ? cursor.slice(2) : undefined,
  })
export const searchCursor = (page: SearchPage) =>
  page.older ? 'b:' + page.older : page.nextChannelsFrom ? 'c:' + page.nextChannelsFrom : null

/** The cached reads a change can affect, as key prefixes. */
export const REFRESH = {
  all: Object.values(ROUTES),
  conversations: [ROUTES.channels, ROUTES.threads, ROUTES.tasks, ROUTES.inbox, ROUTES.follows, ROUTES.workspace],
  inbox: [ROUTES.inbox, ROUTES.follows],
  schedules: [ROUTES.schedules],
  workspace: [ROUTES.workspace],
  members: (channel: string) => [membersKey(channel), peopleKey(channel), ROUTES.workspace],
}
