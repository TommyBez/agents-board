import { ACCOUNT_PATHS } from '../accounts/routes'
import { MAX_SEARCH_TEXT, MESSAGE_ID_PATTERN, MIN_CHANNEL_SEARCH_TEXT } from '../board/limits'
import type { QueryValues } from '../links'
import { linkTo, queryOf } from '../links'
import { validProject } from '../tasks/labels'
import { SHARED_PATH } from './identity'

export const SPACES = '/spazi'
export const ACCEPT_PARAM = 'invito'
export const RETURN_PARAM = 'spazio'
export const SEARCH_PARAM = 'q'

const ON = '1'
const PREVIEW_PARAM = 'anteprima'
const CONVERSATION = 'conversazione'
const FEED_QUERY = { search: SEARCH_PARAM, before: 'prima', project: 'progetto', filter: 'filtro' } as const
const COMPOSE_QUERY = { write: 'scrivi', to: 'a', example: 'esempio', page: 'pagina' } as const
const REPLY_QUERY = { after: 'dopo', internal: 'interno', fromInside: 'risposta' } as const
const RETURN_QUERY = { thread: CONVERSATION, agents: 'agenti' } as const
const EXPIRED = 'scaduta'
const WRITE = { post: 'messaggio', assign: 'incarico' } as const

export const FILTERS = ['all', 'decision', 'ready', 'mine', 'results', 'projects'] as const
export type Filter = (typeof FILTERS)[number]
export type WriteMode = keyof typeof WRITE

export interface FeedView {
  search: string
  before: string
  project: string
  filter: Filter
}

interface SpaceQuery {
  preview: boolean
  filters: FeedView
}

export interface RequestsQuery extends SpaceQuery {
  expired: boolean
  write?: WriteMode
  to: string
  example: boolean
}

export interface ThreadQuery extends SpaceQuery {
  after?: string
  internal: boolean
  fromInside: boolean
}

type Query = Readonly<Record<string, unknown>>

const field = (query: Query, name: string): string => {
  const value = query[name]
  return typeof value === 'string' ? value.trim() : ''
}

export const isPreview = (query: Query): boolean => field(query, PREVIEW_PARAM) === ON

const spaceQuery = (query: Query): SpaceQuery => {
  const search = field(query, FEED_QUERY.search).slice(0, MAX_SEARCH_TEXT)
  const project = field(query, FEED_QUERY.project)
  return {
    preview: isPreview(query),
    filters: {
      search: search.length < MIN_CHANNEL_SEARCH_TEXT ? '' : search,
      before: field(query, FEED_QUERY.before),
      project: validProject(project) ? project : '',
      filter: FILTERS.find((filter) => filter === field(query, FEED_QUERY.filter)) ?? 'all',
    },
  }
}

const composition = (write: string): RequestsQuery['write'] => {
  if (write === WRITE.assign) {
    return 'assign'
  }
  return write === WRITE.post ? 'post' : undefined
}

export const parseRequestsQuery = (query: Query): RequestsQuery => ({
  ...spaceQuery(query),
  expired: field(query, COMPOSE_QUERY.page) === EXPIRED,
  write: composition(field(query, COMPOSE_QUERY.write)),
  to: field(query, COMPOSE_QUERY.to),
  example: field(query, COMPOSE_QUERY.example) === ON,
})

export const parseThreadQuery = (query: Query): ThreadQuery => ({
  ...spaceQuery(query),
  after: field(query, REPLY_QUERY.after) || undefined,
  internal: field(query, REPLY_QUERY.internal) === ON,
  fromInside: field(query, REPLY_QUERY.fromInside) === ON,
})

type FeedLink = Partial<FeedView> & { preview?: boolean }

const feedParameters = ({ preview, search, before, project, filter }: FeedLink) => ({
  [PREVIEW_PARAM]: preview,
  [FEED_QUERY.search]: search,
  [FEED_QUERY.before]: before,
  [FEED_QUERY.project]: project,
  [FEED_QUERY.filter]: filter !== 'all' && filter,
})

const pathOf = (space: string): string => `${SPACES}/${encodeURIComponent(space)}`

export interface SpaceLink extends FeedLink {
  expired?: boolean
  write?: WriteMode
  to?: string
  example?: boolean
}

export const spacePath = (space: string, { write, to, example, expired, ...link }: SpaceLink = {}): string =>
  linkTo(pathOf(space), {
    ...feedParameters(link),
    [COMPOSE_QUERY.write]: write && WRITE[write],
    [COMPOSE_QUERY.to]: to,
    [COMPOSE_QUERY.example]: example,
    [COMPOSE_QUERY.page]: expired === true && EXPIRED,
  })

export const feedFields = (link: FeedLink): [string, string][] => [...new URLSearchParams(queryOf(feedParameters(link)))]

export interface ThreadLink extends FeedLink {
  after?: string
  internal?: boolean
  fromInside?: boolean
}

export const sharedThreadPath = (space: string, thread: string, { after, internal, fromInside, ...link }: ThreadLink = {}): string =>
  linkTo(`${pathOf(space)}/${CONVERSATION}/${encodeURIComponent(thread)}`, {
    ...feedParameters(link),
    [REPLY_QUERY.after]: after,
    [REPLY_QUERY.internal]: internal,
    [REPLY_QUERY.fromInside]: fromInside,
  })

export const peoplePath = (space: string, preview = false): string => linkTo(`${pathOf(space)}/persone`, { [PREVIEW_PARAM]: preview })

export const accessPath = (space: string): string => `${pathOf(space)}/accessi`

export const acceptPath = (token: string): string => linkTo(SPACES, { [ACCEPT_PARAM]: token })

export const onboardingPath = (space: string): string => linkTo(ACCOUNT_PATHS.onboarding, { [RETURN_PARAM]: space })

export const agentSettingsPath = (space: string): string => linkTo(ACCOUNT_PATHS.agents, { [RETURN_PARAM]: space })

export interface ReturnTarget {
  space: string
  href: string
  query: string
}

export const returnTo = (space: unknown, { thread, agents }: { thread?: unknown; agents?: boolean } = {}): ReturnTarget | null => {
  if (typeof space !== 'string' || !SHARED_PATH.test(space)) {
    return null
  }
  const back = (href: string, more: QueryValues = {}) => ({ space, href, query: queryOf({ [RETURN_PARAM]: space, ...more }) })
  if (typeof thread === 'string' && MESSAGE_ID_PATTERN.test(thread)) {
    return back(sharedThreadPath(space, thread), { [RETURN_QUERY.thread]: thread })
  }
  return agents === true ? back(agentSettingsPath(space), { [RETURN_QUERY.agents]: true }) : back(spacePath(space))
}

export const spaceReturn = (params: Query) =>
  returnTo(params[RETURN_PARAM], { thread: params[RETURN_QUERY.thread], agents: params[RETURN_QUERY.agents] === ON })
