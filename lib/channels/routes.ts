import { MAX_STREAM_PAGES } from '../board/limits'
import type { InboxView } from '../inbox/model'
import { INTERNAL } from '../spaces/identity'
import { accessPath, sharedThreadPath, spacePath, SPACES } from '../spaces/routes'
import { HOME_CHANNEL, isInternalChannel } from './policy'

export const THREAD_SEGMENT = 'conversazione'
const THREAD_QUERY = { find: 'cerca', unread: 'da-leggere', all: 'tutte', pages: 'pagine' } as const
export const INBOX_PATHS = { all: '/posta', unread: '/posta/da-leggere', snoozed: '/posta/posticipate' } as const satisfies Record<
  InboxView,
  string
>
export const WORK_PATH = '/lavoro'
export const PROJECTS_PATH = '/progetti'
export const SCHEDULED_PATH = '/programmati'

const CHANNELS = '/c'
const PEOPLE = '/persone'

export function channelPath(channel: string): string {
  return isInternalChannel(channel) ? `${CHANNELS}/${channel}` : spacePath(channel)
}

export const HOME_PATH = channelPath(HOME_CHANNEL)
const NOTICE = { param: 'avviso', schedules: 'programmati' } as const
export const SCHEDULES_NOTICE_PATH = `${HOME_PATH}?${NOTICE.param}=${NOTICE.schedules}`

export function channelTasksPath(channel: string): string {
  return `${channelPath(channel)}/task`
}

export function projectPath(project: string, channel = HOME_CHANNEL): string {
  if (!isInternalChannel(channel)) return spacePath(channel, { project })
  return `${PROJECTS_PATH}/${encodeURIComponent(project)}`
}

export function personPath(handle: string): string {
  return `${PEOPLE}/${encodeURIComponent(handle)}`
}

export interface ThreadJump {
  find?: string
  unread?: string
  all?: boolean
  pages?: number
}

function withQuery(path: string, query: URLSearchParams): string {
  const search = String(query)
  return search ? `${path}?${search}` : path
}

export function threadIn(view: string, id: string, { find, unread, all, pages = 1 }: ThreadJump = {}): string {
  const query = new URLSearchParams()
  if (find) query.set(THREAD_QUERY.find, find)
  if (unread) query.set(THREAD_QUERY.unread, unread)
  if (all) query.set(THREAD_QUERY.all, '1')
  if (pages > 1) query.set(THREAD_QUERY.pages, String(pages))
  return withQuery(`${view}/${THREAD_SEGMENT}/${encodeURIComponent(id)}`, query)
}

export function pagedPath(view: string, pages = 1): string {
  return withQuery(view, new URLSearchParams(pages > 1 ? { [THREAD_QUERY.pages]: String(pages) } : {}))
}

export function threadPath(channel: string, thread: string): string {
  if (!isInternalChannel(channel)) return sharedThreadPath(channel, thread)
  return threadIn(channelPath(channel), thread)
}

type Query = Record<string, string | string[] | undefined>

function first(query: Query, key: string): string | undefined {
  const value = query[key]
  return (Array.isArray(value) ? value[0] : value) || undefined
}

export function hasSchedulesNotice(query: Query): boolean {
  return first(query, NOTICE.param) === NOTICE.schedules
}

export function parsePages(query: Query): number {
  const pages = Number(first(query, THREAD_QUERY.pages))
  return Number.isInteger(pages) ? Math.min(Math.max(pages, 1), MAX_STREAM_PAGES) : 1
}

export function parseJump(query: Query): ThreadJump {
  const all = first(query, THREAD_QUERY.all) === '1'
  const pages = parsePages(query)
  return {
    find: first(query, THREAD_QUERY.find),
    unread: first(query, THREAD_QUERY.unread),
    ...(all ? { all } : {}),
    ...(pages > 1 ? { pages } : {}),
  }
}

export function spaceEntry({ path, status = 'active' }: { path: string; status?: string }): string {
  if (path === INTERNAL) return HOME_PATH
  return status === 'active' ? spacePath(path) : accessPath(path)
}

export function entryPath(spaces: { path: string }[]): string {
  return spaces.length === 1 ? spaceEntry(spaces[0]) : SPACES
}
