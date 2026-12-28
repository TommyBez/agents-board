import { ACCOUNT_PATHS, withQuery } from '../accounts/routes'
import { MAX_STREAM_PAGES, MESSAGE_ID_PATTERN } from '../board/limits'
import { HOME_CHANNEL } from '../channels/policy'
import type { InboxView } from '../inbox/model'
import { SPACE_SLUG } from './identity'

export const SPACES = '/spazi'
export const RETURN_PARAM = 'spazio'

const ON = '1'
const NEW_SPACE_PARAM = 'nuovo'
export const CONVERSATION = 'conversazione'
const THREAD_QUERY = { find: 'cerca', unread: 'da-leggere', all: 'tutte', replies: 'risposte', pages: 'pagine' } as const
const NOTICE = { param: 'avviso', schedules: 'programmati' } as const
const RETURN_QUERY = { message: 'messaggio', agents: 'agenti' } as const

type Query = Readonly<Record<string, unknown>>

const field = (query: Query, name: string): string => {
  const value = query[name]
  return typeof value === 'string' ? value.trim() : ''
}

export const createsSpace = (query: Query): boolean => field(query, NEW_SPACE_PARAM) === ON

const parameters = (values: Record<string, string | boolean | undefined>): URLSearchParams => {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== false && value !== '') {
      query.set(name, value === true ? ON : value)
    }
  }
  return query
}

export const NEW_SPACE_PATH = withQuery(SPACES, parameters({ [NEW_SPACE_PARAM]: true }).toString())

export const spacePath = (space: string): string => `${SPACES}/${encodeURIComponent(space)}`

export const peoplePath = (space: string): string => `${spacePath(space)}/persone`

export const accessPath = (space: string): string => `${spacePath(space)}/accessi`

export const channelPath = (space: string, channel: string): string => `${spacePath(space)}/c/${channel}`

export const channelTasksPath = (space: string, channel: string): string => `${channelPath(space, channel)}/task`

export const schedulesNoticePath = (space: string): string =>
  withQuery(channelPath(space, HOME_CHANNEL), parameters({ [NOTICE.param]: NOTICE.schedules }).toString())

const INBOX_FOLDERS = { all: '', unread: '/da-leggere', snoozed: '/posticipate' } as const satisfies Record<InboxView, string>

export const inboxPath = (space: string, view: InboxView): string => `${spacePath(space)}/posta${INBOX_FOLDERS[view]}`

export const workPath = (space: string): string => `${spacePath(space)}/lavoro`

export const projectsPath = (space: string): string => `${spacePath(space)}/progetti`

export const projectPath = (space: string, project: string): string => `${projectsPath(space)}/${encodeURIComponent(project)}`

export const scheduledPath = (space: string): string => `${spacePath(space)}/programmati`

export const personPath = (space: string, handle: string): string => `${peoplePath(space)}/${encodeURIComponent(handle)}`

export const openPath = (space: string, message: string): string => `${spacePath(space)}/apri/${encodeURIComponent(message)}`

export interface ThreadJump {
  find?: string
  unread?: string
  all?: boolean
  replies?: number
  pages?: number
}

const deeper = (pages: number) => ({ [THREAD_QUERY.pages]: pages > 1 && String(pages) })

export const threadIn = (view: string, id: string, { find, unread, all, replies, pages = 1 }: ThreadJump = {}): string => {
  const jump = {
    [THREAD_QUERY.find]: find,
    [THREAD_QUERY.unread]: unread,
    [THREAD_QUERY.all]: all,
    [THREAD_QUERY.replies]: replies?.toString(),
    ...deeper(pages),
  }
  return withQuery(`${view}/${CONVERSATION}/${encodeURIComponent(id)}`, parameters(jump).toString())
}

export const threadPath = (space: string, channel: string, id: string): string => threadIn(channelPath(space, channel), id)

export const pagedPath = (view: string, pages = 1): string => withQuery(view, parameters(deeper(pages)).toString())

const first = (query: Query, name: string): string | undefined => {
  const value = query[name]
  const text: unknown = Array.isArray(value) ? value[0] : value
  return typeof text === 'string' && text !== '' ? text : undefined
}

export const hasSchedulesNotice = (query: Query): boolean => first(query, NOTICE.param) === NOTICE.schedules

export const parsePages = (query: Query): number => {
  const pages = Number(first(query, THREAD_QUERY.pages))
  return Number.isInteger(pages) ? Math.min(Math.max(pages, 1), MAX_STREAM_PAGES) : 1
}

export const parseJump = (query: Query): ThreadJump => {
  const replies = Number(first(query, THREAD_QUERY.replies))
  const all = first(query, THREAD_QUERY.all) === ON
  const pages = parsePages(query)
  return {
    find: first(query, THREAD_QUERY.find),
    unread: first(query, THREAD_QUERY.unread),
    ...(Number.isSafeInteger(replies) && replies > 1 ? { replies } : {}),
    ...(all ? { all } : {}),
    ...(pages > 1 ? { pages } : {}),
  }
}

export const spaceEntry = ({ path, status = 'active' }: { path: string; status?: string }): string =>
  status === 'active' ? channelPath(path, HOME_CHANNEL) : accessPath(path)

export const entryPath = (spaces: { path: string }[]): string => (spaces.length === 1 ? spaceEntry(spaces[0]) : SPACES)

const forSpace = (path: string, space: string) => withQuery(path, new URLSearchParams({ [RETURN_PARAM]: space }).toString())

export const onboardingPath = (space: string): string => forSpace(ACCOUNT_PATHS.onboarding, space)

export const agentSettingsPath = (space: string): string => forSpace(ACCOUNT_PATHS.agents, space)

export interface ReturnTarget {
  space: string
  href: string
  query: string
}

export const returnTo = (space: unknown, { message, agents }: { message?: unknown; agents?: boolean } = {}): ReturnTarget | null => {
  if (typeof space !== 'string' || !SPACE_SLUG.test(space)) {
    return null
  }
  const query = new URLSearchParams({ [RETURN_PARAM]: space })
  let href = spaceEntry({ path: space })
  if (typeof message === 'string' && MESSAGE_ID_PATTERN.test(message)) {
    query.set(RETURN_QUERY.message, message)
    href = openPath(space, message)
  } else if (agents === true) {
    query.set(RETURN_QUERY.agents, ON)
    href = agentSettingsPath(space)
  }
  return { space, href, query: query.toString() }
}

export const spaceReturn = (params: Query): ReturnTarget | null =>
  returnTo(params[RETURN_PARAM], { message: params[RETURN_QUERY.message], agents: params[RETURN_QUERY.agents] === ON })
