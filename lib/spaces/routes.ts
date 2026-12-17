import { ACCOUNT_PATHS, withQuery } from '../accounts/routes'
import { MAX_SEARCH_TEXT, MESSAGE_ID_PATTERN, MIN_CHANNEL_SEARCH_TEXT } from '../board/limits'
import { validProject } from '../tasks/labels'
import { SHARED_PATH } from './identity'

export const SPACES = '/spazi'
export const ACCEPT_PARAM = 'invito'
export const RETURN_PARAM = 'spazio'
export const WRITE_ANCHOR = 'scrivi'
export const SEARCH_PARAM = 'q'

const KEYS = {
  view: 'vista',
  thread: 'thread',
  preview: 'anteprima',
  search: SEARCH_PARAM,
  before: 'prima',
  project: 'progetto',
  filter: 'filtro',
  write: 'scrivi',
  to: 'a',
  example: 'esempio',
  page: 'pagina',
  after: 'dopo',
  internal: 'interno',
  fromInside: 'risposta',
  agents: 'agenti',
} as const

const ON = '1'
const PEOPLE = 'persone'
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

export interface RequestsView {
  kind: 'requests'
  expired: boolean
  write?: WriteMode
  to: string
  example: boolean
}

interface ThreadView {
  kind: 'thread'
  thread: string
  after?: string
  internal: boolean
  fromInside: boolean
}

type SpaceView = { preview: boolean; filters: FeedView } & ({ kind: 'people' } | ThreadView | RequestsView)

export function parseSpaceView(query: Readonly<Record<string, unknown>>): SpaceView {
  const field = (key: keyof typeof KEYS) => {
    const value = query[KEYS[key]]
    return typeof value === 'string' ? value.trim() : ''
  }
  const search = field('search').slice(0, MAX_SEARCH_TEXT)
  const shared = {
    preview: field('preview') === ON,
    filters: {
      search: search.length < MIN_CHANNEL_SEARCH_TEXT ? '' : search,
      before: field('before'),
      project: validProject(field('project')) ? field('project') : '',
      filter: FILTERS.find((filter) => filter === field('filter')) ?? 'all',
    },
  }
  if (field('view') === PEOPLE) return { ...shared, kind: 'people' }
  const thread = field('thread')
  if (thread) {
    const after = field('after') || undefined
    return { ...shared, kind: 'thread', thread, after, internal: field('internal') === ON, fromInside: field('fromInside') === ON }
  }
  const write = field('write')
  return {
    ...shared,
    kind: 'requests',
    expired: field('page') === EXPIRED,
    write: write === WRITE.assign ? 'assign' : write === WRITE.post ? 'post' : undefined,
    to: field('to'),
    example: field('example') === ON,
  }
}

type Link = Partial<Record<keyof typeof KEYS, string | boolean>>
type FeedLink = Partial<FeedView> & { preview?: boolean }

function parameters(link: Link): URLSearchParams {
  const query = new URLSearchParams()
  for (const key of Object.keys(link) as (keyof Link)[]) {
    const value = link[key]
    if (value) query.set(KEYS[key], value === true ? ON : value)
  }
  return query
}

function feedLink({ preview, search, before, project, filter }: FeedLink): Link {
  return { preview, search, before, project, filter: filter !== 'all' && filter }
}

function pathOf(space: string): string {
  return `${SPACES}/${encodeURIComponent(space)}`
}

function href(path: string, link: Link, compose = false): string {
  return withQuery(path, parameters(link).toString()) + (compose ? `#${WRITE_ANCHOR}` : '')
}

export interface SpaceLink extends FeedLink {
  expired?: boolean
  write?: WriteMode
  to?: string
  example?: boolean
}

export function spacePath(space: string, link: SpaceLink = {}): string {
  const { write, to, example, expired } = link
  return href(pathOf(space), { ...feedLink(link), write: write && WRITE[write], to, example, page: expired && EXPIRED }, Boolean(write))
}

export function feedFields(link: FeedLink): [string, string][] {
  return [...parameters(feedLink(link))]
}

export function sharedThreadPath(
  space: string,
  thread: string,
  link: FeedLink & { after?: string; internal?: boolean; fromInside?: boolean } = {},
): string {
  const { after, internal, fromInside } = link
  return href(pathOf(space), { thread, ...feedLink(link), after, internal, fromInside }, internal)
}

export function peoplePath(space: string, preview = false): string {
  return href(pathOf(space), { view: PEOPLE, preview })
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
    query.set(KEYS.thread, thread)
    destination = sharedThreadPath(space, thread)
  } else if (agents) {
    query.set(KEYS.agents, ON)
    destination = agentSettingsPath(space)
  }
  return { space, href: destination, query: query.toString() }
}

export function spaceReturn(params: Readonly<Record<string, unknown>>) {
  return returnTo(params[RETURN_PARAM], { thread: params[KEYS.thread], agents: params[KEYS.agents] === ON })
}
