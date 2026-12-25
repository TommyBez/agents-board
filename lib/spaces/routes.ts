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
const CONVERSATION = 'conversazione'
const AGENTS_PARAM = 'agenti'
const EXPIRED = 'scaduta'
const WRITE = { post: 'messaggio', assign: 'incarico' } as const
const PARAMS = {
  preview: 'anteprima',
  search: SEARCH_PARAM,
  before: 'prima',
  project: 'progetto',
  filter: 'filtro',
  write: 'scrivi',
  to: 'a',
  example: 'esempio',
  expired: 'pagina',
  after: 'dopo',
  internal: 'interno',
  fromInside: 'risposta',
} as const

export const FILTERS = ['all', 'decision', 'ready', 'mine', 'results', 'projects'] as const
export type Filter = (typeof FILTERS)[number]
export type WriteMode = keyof typeof WRITE

type Query = Readonly<Record<string, unknown>>

const field = (query: Query, name: keyof typeof PARAMS): string => {
  const value = query[PARAMS[name]]
  return typeof value === 'string' ? value.trim() : ''
}

export const isPreview = (query: Query): boolean => field(query, 'preview') === ON

export const parseSpaceQuery = (query: Query) => {
  const search = field(query, 'search').slice(0, MAX_SEARCH_TEXT)
  const project = field(query, 'project')
  return {
    preview: isPreview(query),
    filters: {
      search: search.length < MIN_CHANNEL_SEARCH_TEXT ? '' : search,
      before: field(query, 'before'),
      project: validProject(project) ? project : '',
      filter: FILTERS.find((filter) => filter === field(query, 'filter')) ?? 'all',
    },
    write: (['post', 'assign'] as const).find((mode) => WRITE[mode] === field(query, 'write')),
    to: field(query, 'to'),
    example: field(query, 'example') === ON,
    expired: field(query, 'expired') === EXPIRED,
    after: field(query, 'after') || undefined,
    internal: field(query, 'internal') === ON,
    fromInside: field(query, 'fromInside') === ON,
  }
}

export type SpaceQuery = ReturnType<typeof parseSpaceQuery>
export type FeedView = SpaceQuery['filters']
export type SpaceLink = Partial<FeedView & Omit<SpaceQuery, 'filters'>>

const parameters = ({ filter, write, expired, ...link }: SpaceLink): QueryValues => {
  const values: QueryValues = {
    ...link,
    filter: filter !== 'all' && filter,
    write: write && WRITE[write],
    expired: expired === true && EXPIRED,
  }
  return Object.fromEntries(Object.entries(PARAMS).map(([name, param]) => [param, values[name]]))
}

const pathOf = (space: string): string => `${SPACES}/${encodeURIComponent(space)}`

export const spacePath = (space: string, link: SpaceLink = {}): string => linkTo(pathOf(space), parameters(link))

export const feedFields = (link: SpaceLink): [string, string][] => [...new URLSearchParams(queryOf(parameters(link)))]

export const sharedThreadPath = (space: string, thread: string, link: SpaceLink = {}): string =>
  linkTo(`${pathOf(space)}/${CONVERSATION}/${encodeURIComponent(thread)}`, parameters(link))

export const peoplePath = (space: string, preview = false): string => linkTo(`${pathOf(space)}/persone`, parameters({ preview }))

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
    return back(sharedThreadPath(space, thread), { [CONVERSATION]: thread })
  }
  return agents === true ? back(agentSettingsPath(space), { [AGENTS_PARAM]: true }) : back(spacePath(space))
}

export const spaceReturn = (params: Query) =>
  returnTo(params[RETURN_PARAM], { thread: params[CONVERSATION], agents: params[AGENTS_PARAM] === ON })
