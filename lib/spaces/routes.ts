import { ACCOUNT_PATHS, withQuery } from '../accounts/routes'
import { MAX_SEARCH_TEXT, MESSAGE_ID_PATTERN, MIN_CHANNEL_SEARCH_TEXT } from '../board/limits'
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

function field(query: Query, name: string): string {
  const value = query[name]
  return typeof value === 'string' ? value.trim() : ''
}

export function isPreview(query: Query): boolean {
  return field(query, PREVIEW_PARAM) === ON
}

function spaceQuery(query: Query): SpaceQuery {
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

export function parseRequestsQuery(query: Query): RequestsQuery {
  const write = field(query, COMPOSE_QUERY.write)
  return {
    ...spaceQuery(query),
    expired: field(query, COMPOSE_QUERY.page) === EXPIRED,
    write: write === WRITE.assign ? 'assign' : write === WRITE.post ? 'post' : undefined,
    to: field(query, COMPOSE_QUERY.to),
    example: field(query, COMPOSE_QUERY.example) === ON,
  }
}

export function parseThreadQuery(query: Query): ThreadQuery {
  return {
    ...spaceQuery(query),
    after: field(query, REPLY_QUERY.after) || undefined,
    internal: field(query, REPLY_QUERY.internal) === ON,
    fromInside: field(query, REPLY_QUERY.fromInside) === ON,
  }
}

type FeedLink = Partial<FeedView> & { preview?: boolean }

function parameters(values: Record<string, string | boolean | undefined>): URLSearchParams {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) if (value) query.set(name, value === true ? ON : value)
  return query
}

function feedParameters({ preview, search, before, project, filter }: FeedLink) {
  return {
    [PREVIEW_PARAM]: preview,
    [FEED_QUERY.search]: search,
    [FEED_QUERY.before]: before,
    [FEED_QUERY.project]: project,
    [FEED_QUERY.filter]: filter !== 'all' && filter,
  }
}

function pathOf(space: string): string {
  return `${SPACES}/${encodeURIComponent(space)}`
}

export interface SpaceLink extends FeedLink {
  expired?: boolean
  write?: WriteMode
  to?: string
  example?: boolean
}

export function spacePath(space: string, link: SpaceLink = {}): string {
  const { write, to, example, expired } = link
  const compose = {
    [COMPOSE_QUERY.write]: write && WRITE[write],
    [COMPOSE_QUERY.to]: to,
    [COMPOSE_QUERY.example]: example,
    [COMPOSE_QUERY.page]: expired && EXPIRED,
  }
  return withQuery(pathOf(space), parameters({ ...feedParameters(link), ...compose }).toString())
}

export function feedFields(link: FeedLink): [string, string][] {
  return [...parameters(feedParameters(link))]
}

export interface ThreadLink extends FeedLink {
  after?: string
  internal?: boolean
  fromInside?: boolean
}

export function sharedThreadPath(space: string, thread: string, link: ThreadLink = {}): string {
  const { after, internal, fromInside } = link
  const replies = { [REPLY_QUERY.after]: after, [REPLY_QUERY.internal]: internal, [REPLY_QUERY.fromInside]: fromInside }
  const path = `${pathOf(space)}/${CONVERSATION}/${encodeURIComponent(thread)}`
  return withQuery(path, parameters({ ...feedParameters(link), ...replies }).toString())
}

export function peoplePath(space: string, preview = false): string {
  return withQuery(`${pathOf(space)}/persone`, parameters({ [PREVIEW_PARAM]: preview }).toString())
}

export function accessPath(space: string): string {
  return `${pathOf(space)}/accessi`
}

export function acceptPath(token: string): string {
  return withQuery(SPACES, new URLSearchParams({ [ACCEPT_PARAM]: token }).toString())
}

const forSpace = (path: string, space: string) => withQuery(path, new URLSearchParams({ [RETURN_PARAM]: space }).toString())

export function onboardingPath(space: string): string {
  return forSpace(ACCOUNT_PATHS.onboarding, space)
}

export function agentSettingsPath(space: string): string {
  return forSpace(ACCOUNT_PATHS.agents, space)
}

export interface ReturnTarget {
  space: string
  href: string
  query: string
}

export function returnTo(space: unknown, { thread, agents }: { thread?: unknown; agents?: boolean } = {}): ReturnTarget | null {
  if (typeof space !== 'string' || !SHARED_PATH.test(space)) return null
  const query = new URLSearchParams({ [RETURN_PARAM]: space })
  let destination = spacePath(space)
  if (typeof thread === 'string' && MESSAGE_ID_PATTERN.test(thread)) {
    query.set(RETURN_QUERY.thread, thread)
    destination = sharedThreadPath(space, thread)
  } else if (agents) {
    query.set(RETURN_QUERY.agents, ON)
    destination = agentSettingsPath(space)
  }
  return { space, href: destination, query: query.toString() }
}

export function spaceReturn(params: Query) {
  return returnTo(params[RETURN_PARAM], { thread: params[RETURN_QUERY.thread], agents: params[RETURN_QUERY.agents] === ON })
}
