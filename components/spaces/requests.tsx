import { ArrowRight, ChevronRight, ClipboardList, PenLine, Search, X } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { MAX_SEARCH_TEXT, MIN_CHANNEL_SEARCH_TEXT } from '@/lib/board/limits'
import { listAuthorizedClients } from '@/lib/connections/clients'
import { visibleIn } from '@/lib/spaces/feed'
import type { activity } from '@/lib/spaces/feed'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import { accessPath, feedFields, FILTERS, SEARCH_PARAM, spacePath } from '@/lib/spaces/routes'
import type { Filter, RequestsQuery, SpaceLink, WriteMode } from '@/lib/spaces/routes'
import type { SpaceViewer } from '@/lib/spaces/viewer'
import { cn } from '@/lib/utils'

import { AssignmentComposer } from './composer/assignment'
import { MessageComposer } from './composer/message'
import { FeedLayout, TOOLBAR } from './layouts'
import { heading, link, Panel, subheading } from './panel'
import { Lookup } from './people'
import { Empty, Rows } from './rows'
import { RequestRowsSkeleton } from './skeletons'
import { introduction, Welcome } from './welcome'
import type { AgentConnection } from './welcome'

interface RequestsProps {
  space: SpaceIntro
  viewer: SpaceViewer
  people: Promise<Participant[]>
  feed: ReturnType<typeof activity>
  destination: (update?: SpaceLink) => string
  threadPath: (id: string) => string
  query: RequestsQuery
}

const FILTER_NAMES: Record<Filter, string> = {
  all: 'Tutto',
  decision: 'Da decidere',
  ready: 'Da prendere',
  mine: 'Il mio lavoro',
  results: 'Risultati',
  projects: 'Progetti',
}

const PERSONAL = new Set<Filter>(['decision', 'mine'])

const recipientsFor = (people: Participant[], { person }: SpaceViewer) =>
  person ? people.filter(({ canWrite, handle }) => canWrite && handle !== person.handle) : []

const connectionOf = (agents: Participant[], clients: { enabled: boolean }[]): AgentConnection => {
  if (agents.length) {
    return 'seen'
  }
  if (clients.some((client) => client.enabled)) {
    return 'consent'
  }
  return clients.length ? 'waiting' : 'new'
}

const welcome = async ({ space, viewer, query, ...data }: RequestsProps) => {
  const { person, side, welcomed } = viewer
  const { search, before, project, filter } = query.filters
  const unfiltered = !search && !before && !project && filter === 'all' && !query.expired
  if (welcomed || (person && !unfiltered)) {
    return null
  }
  const [people, feed, clients] = await Promise.all([data.people, data.feed, person ? listAuthorizedClients(person.userId) : []])
  const { first } = introduction(side, people)
  const agents = people.filter(({ via }) => person !== null && via === person.handle)
  if (person) {
    const writing = query.write !== undefined && recipientsFor(people, viewer).length > 0
    const own = new Set([person.handle, ...agents.map(({ handle }) => handle)])
    if (writing || feed.items.some(({ author }) => own.has(author.handle)) || (side === 'team' && first !== undefined)) {
      return null
    }
  }
  const bound = clients.filter((client) => client.spaceId === space.id)
  return { people, connection: connectionOf(agents, bound), first, standalone: unfiltered && !feed.items.length && feed.older === null }
}

export const Requests = async (props: RequestsProps) => {
  const { space, viewer, query } = props
  const greeting = await welcome(props)
  if (greeting?.standalone === true) {
    return (
      <div className="mx-auto max-w-4xl">
        <Welcome space={space} viewer={viewer} people={greeting.people} connection={greeting.connection}>
          {greeting.first !== undefined && greeting.connection !== 'seen' && (
            <Link className={`${link} min-h-10 px-1`} href={spacePath(space.path, { write: 'assign' })}>
              <ClipboardList className="size-4" aria-hidden /> Affida un incarico
            </Link>
          )}
        </Welcome>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      {query.expired && <output className="block rounded-xl border bg-white p-4 text-sm">La pagina richiesta è scaduta.</output>}
      {greeting && <Welcome space={space} viewer={viewer} people={greeting.people} connection={greeting.connection} />}
      <FeedLayout
        aside={
          <Suspense fallback={<Skeleton className="h-56 rounded-2xl" />}>
            <Contacts {...props} />
          </Suspense>
        }
      >
        {viewer.person && query.write && (
          <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
            <NewRequest {...props} writer={viewer.person.handle} mode={query.write} />
          </Suspense>
        )}
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
          {greeting ? <h2 className={subheading}>In arrivo</h2> : <h1 className={heading}>In arrivo</h1>}
          {viewer.person && !query.write && (
            <Suspense
              fallback={
                <div className="flex gap-2">
                  <Skeleton className="h-9 w-24 rounded-lg" />
                  <Skeleton className="h-9 w-44 rounded-lg" />
                </div>
              }
            >
              <WriteLinks {...props} />
            </Suspense>
          )}
        </div>
        <Panel>
          <Toolbar {...props} />
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento dell’elenco…">
                <RequestRowsSkeleton />
              </SkeletonStatus>
            }
          >
            <List {...props} />
          </Suspense>
        </Panel>
      </FeedLayout>
    </div>
  )
}

const NewRequest = async ({
  space,
  viewer,
  query,
  destination,
  writer,
  mode,
  ...data
}: RequestsProps & { writer: string; mode: WriteMode }) => {
  const people = await data.people
  const recipients = recipientsFor(people, viewer)
  if (!recipients.length) {
    return null
  }
  const recipient = query.to ? recipients.find((person) => person.handle === query.to) : introduction(viewer.side, people).first
  const suggest = viewer.side === 'client' && (query.example || (mode === 'assign' && !viewer.welcomed))
  const Composer = mode === 'assign' ? AssignmentComposer : MessageComposer
  return (
    <Composer
      key={recipient?.handle}
      space={space}
      writer={writer}
      to={recipient?.handle}
      recipients={recipients}
      suggestion={suggest ? space.example : undefined}
      close={destination()}
    />
  )
}

const WriteLinks = async ({ viewer, destination, people }: RequestsProps) => {
  if (!recipientsFor(await people, viewer).length) {
    return null
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Link className="button" href={destination({ write: 'post' })}>
        <PenLine />
        Scrivi
      </Link>
      <Link className="button primary" href={destination({ write: 'assign' })}>
        <ClipboardList />
        Affida un incarico
      </Link>
    </div>
  )
}

const Toolbar = ({ space, viewer, query, feed, destination }: RequestsProps) => {
  const { search, filter, project } = query.filters
  return (
    <div className={cn('space-y-3', TOOLBAR)}>
      <search>
        <form action={spacePath(space.path)} className="flex items-center gap-2">
          <label className="text-muted-foreground flex min-w-0 flex-1 items-center gap-2">
            <Search aria-hidden size={17} className="shrink-0" />
            <input
              aria-label="Cerca in Richieste"
              type="search"
              name={SEARCH_PARAM}
              key={search}
              defaultValue={search}
              className="text-foreground placeholder:text-muted-foreground min-h-9 min-w-0 flex-1 rounded px-1 text-[15px]"
              placeholder="Cerca in Richieste"
              maxLength={MAX_SEARCH_TEXT}
              minLength={MIN_CHANNEL_SEARCH_TEXT}
            />
          </label>
          {feedFields({ preview: viewer.preview, filter, project }).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {search && (
            <Link className="icon-btn" href={destination({ search: '', before: '' })} aria-label="Azzera ricerca">
              <X />
            </Link>
          )}
          <button type="submit" className="button small">
            Cerca
          </button>
        </form>
      </search>
      <nav className="flex flex-wrap gap-1" aria-label="Filtri richieste">
        {FILTERS.filter((f) => viewer.person !== null || !PERSONAL.has(f)).map((f) => (
          <Link
            key={f}
            aria-current={f === filter ? 'page' : undefined}
            href={destination({ filter: f, before: '', project: '' })}
            className="text-secondary-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-primary flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium"
          >
            {FILTER_NAMES[f]}
            {f === 'decision' && (
              <Suspense fallback={null}>
                <DecisionCount feed={feed} />
              </Suspense>
            )}
          </Link>
        ))}
      </nav>
      {filter === 'projects' && (
        <Suspense fallback={<Skeleton className="h-8 w-40 rounded-md" />}>
          <Projects feed={feed} destination={destination} />
        </Suspense>
      )}
      {project && (
        <Link className={link} href={destination({ project: '', before: '' })}>
          {project} <X size={14} />
        </Link>
      )}
    </div>
  )
}

const DecisionCount = async ({ feed }: Pick<RequestsProps, 'feed'>) => {
  const { items } = await feed
  const count = items.filter((row) => row.decides).length
  return count > 0 && <span className="bg-primary rounded-md px-1.5 text-xs text-white">{count}</span>
}

const Projects = async ({ feed, destination }: Pick<RequestsProps, 'feed' | 'destination'>) => {
  const { items } = await feed
  const names = new Set(items.map((row) => row.project).filter(Boolean))
  return (
    <nav aria-label="Progetti" className="flex flex-wrap items-center gap-2">
      {Array.from(names, (name) => (
        <Link className="button small" key={name} href={destination({ project: name, before: '' })}>
          {name}
        </Link>
      ))}
    </nav>
  )
}

const emptyText = ({
  search,
  filter,
  preview,
  unreachable,
}: {
  search: string
  filter: Filter
  preview: boolean
  unreachable: boolean
}) => {
  if (search) {
    return 'Nessun risultato in questa pagina.'
  }
  if (filter === 'all' && preview) {
    return 'La cronologia è vuota.'
  }
  return filter === 'all' && unreachable ? 'Nessun destinatario disponibile.' : 'Nessuna richiesta.'
}

const List = async ({ space, viewer, query, destination, threadPath, ...data }: RequestsProps) => {
  const [people, feed] = await Promise.all([data.people, data.feed])
  const { search, before, filter } = query.filters
  const items = feed.items.filter((item) => visibleIn(item, filter))
  const unreachable = viewer.person !== null && !recipientsFor(people, viewer).length
  return (
    <>
      {items.length > 0 ? (
        <Rows items={items} href={(item) => threadPath(item.id)} />
      ) : (
        <Empty>
          {emptyText({ search, filter, preview: viewer.preview, unreachable })}
          {unreachable && viewer.canManage && (
            <Link className={`ml-1 ${link}`} href={accessPath(space.path)}>
              Invita una persona <ArrowRight size={14} />
            </Link>
          )}
        </Empty>
      )}
      {(before !== '' || feed.older !== null) && (
        <div className="flex justify-between gap-2 border-t p-4">
          {before && (
            <Link className={link} href={destination({ before: '' })}>
              Più recenti
            </Link>
          )}
          {feed.older !== null && (
            <Link className={`ml-auto ${link}`} href={destination({ before: feed.older })}>
              Precedenti <ChevronRight size={14} />
            </Link>
          )}
        </div>
      )}
    </>
  )
}

const Contacts = async ({ space, viewer, people }: RequestsProps) => <Lookup space={space} viewer={viewer} people={await people} />
