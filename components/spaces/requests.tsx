import { ArrowRight, ChevronRight, ClipboardList, PenLine, Search, X } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { spaceSession } from '@/app/spazi/[space]/space'
import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Button, ButtonLink } from '@/components/ui/button'
import { asBoardError, isStalePage } from '@/lib/board/errors'
import { MAX_SEARCH_TEXT, MIN_CHANNEL_SEARCH_TEXT } from '@/lib/board/limits'
import { listAuthorizedClients } from '@/lib/connections/clients'
import { MAX_CURSOR } from '@/lib/inputs'
import type { SessionMember } from '@/lib/session'
import { activity, visibleIn } from '@/lib/spaces/feed'
import type { Participant, Space } from '@/lib/spaces/model'
import { accessPath, feedFields, FILTERS, SEARCH_PARAM, sharedThreadPath, spacePath } from '@/lib/spaces/routes'
import type { Filter, SpaceQuery, SpaceLink, WriteMode } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { AssignmentComposer } from './composer/assignment'
import { MessageComposer } from './composer/message'
import { FeedLayout, TOOLBAR, heading, link, Panel, subheading } from './layouts'
import { Lookup } from './people'
import { Empty, Rows } from './rows'
import { RequestRowsSkeleton } from './skeletons'
import { introduction, Welcome } from './welcome'
import type { AgentConnection } from './welcome'

interface RequestsProps {
  space: Space
  me: SessionMember | null
  people: Promise<Participant[]>
  feed: ReturnType<typeof activity>
  destination: (update?: SpaceLink) => string
  query: SpaceQuery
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

const recipientsFor = (people: Participant[], me: SessionMember | null) =>
  me ? people.filter(({ canWrite, handle }) => canWrite && handle !== me.handle) : []

const connectionOf = (agents: Participant[], clients: { enabled: boolean }[]): AgentConnection => {
  if (agents.length) {
    return 'seen'
  }
  if (clients.some((client) => client.enabled)) {
    return 'consent'
  }
  return clients.length ? 'waiting' : 'new'
}

const welcome = async ({ space, me, query, ...data }: RequestsProps) => {
  const { search, before, project, filter } = query.filters
  const unfiltered = !search && !before && !project && filter === 'all' && !query.expired
  if (space.welcomed || (me && !unfiltered)) {
    return null
  }
  const [people, feed, clients] = await Promise.all([data.people, data.feed, me ? listAuthorizedClients(me.userId) : []])
  const { first } = introduction(space.side, people)
  const agents = people.filter(({ via }) => me !== null && via === me.handle)
  if (me) {
    const writing = query.write !== undefined && recipientsFor(people, me).length > 0
    const own = new Set([me.handle, ...agents.map(({ handle }) => handle)])
    if (writing || feed.items.some(({ author }) => own.has(author.handle)) || (space.side === 'team' && first !== undefined)) {
      return null
    }
  }
  const bound = clients.filter((client) => client.spaceId === space.id)
  return { people, connection: connectionOf(agents, bound), first, standalone: unfiltered && !feed.items.length && feed.older === null }
}

export const Requests = async ({ path, query }: { path: string; query: SpaceQuery }) => {
  const { space, actor, me } = await spaceSession(path, query.preview, '')
  const { filters } = query
  const destination = (update: SpaceLink = {}) => spacePath(path, { preview: me === null, ...filters, ...update })
  const recover = () => redirect(destination({ before: '', expired: true }))
  if (filters.before.length > MAX_CURSOR) {
    recover()
  }
  const readFeed = async () => {
    try {
      return await activity(actor, filters, me)
    } catch (error) {
      if (filters.before && (isStalePage(error) || asBoardError(error)?.status === 400)) {
        return recover()
      }
      throw error
    }
  }
  const props = { space, me, query, destination, people: actor.people(), feed: readFeed() }
  const greeting = await welcome(props)
  if (greeting?.standalone === true) {
    return (
      <div className="mx-auto max-w-4xl">
        <Welcome space={space} me={me} people={greeting.people} connection={greeting.connection}>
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
      {greeting && <Welcome space={space} me={me} people={greeting.people} connection={greeting.connection} />}
      <FeedLayout
        aside={
          <Suspense fallback={<Skeleton className="h-56 rounded-2xl" />}>
            <Lookup {...props} />
          </Suspense>
        }
      >
        {me && query.write && (
          <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
            <NewRequest {...props} writer={me.handle} mode={query.write} />
          </Suspense>
        )}
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
          {greeting ? <h2 className={subheading}>In arrivo</h2> : <h1 className={heading}>In arrivo</h1>}
          {me && !query.write && (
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
  me,
  query,
  destination,
  writer,
  mode,
  ...data
}: RequestsProps & { writer: string; mode: WriteMode }) => {
  const people = await data.people
  const recipients = recipientsFor(people, me)
  if (!recipients.length) {
    return null
  }
  const recipient = query.to ? recipients.find((person) => person.handle === query.to) : introduction(space.side, people).first
  const suggest = space.side === 'client' && (query.example || (mode === 'assign' && !space.welcomed))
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

const WriteLinks = async ({ me, destination, people }: RequestsProps) => {
  if (!recipientsFor(await people, me).length) {
    return null
  }
  return (
    <div className="flex flex-wrap gap-2">
      <ButtonLink icon={PenLine} label="Scrivi" href={destination({ write: 'post' })} />
      <ButtonLink icon={ClipboardList} label="Affida un incarico" className="primary" href={destination({ write: 'assign' })} />
    </div>
  )
}

const Toolbar = ({ space, me, query, feed, destination }: RequestsProps) => {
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
          {feedFields({ preview: me === null, filter, project }).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {search && <ButtonLink icon={X} href={destination({ search: '', before: '' })} aria-label="Azzera ricerca" />}
          <Button label="Cerca" type="submit" className="small" />
        </form>
      </search>
      <nav className="flex flex-wrap gap-1" aria-label="Filtri richieste">
        {FILTERS.filter((f) => me !== null || !PERSONAL.has(f)).map((f) => (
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
        <ButtonLink label={name} className="small" key={name} href={destination({ project: name, before: '' })} />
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

const List = async ({ space, me, query, destination, ...data }: RequestsProps) => {
  const [people, feed] = await Promise.all([data.people, data.feed])
  const { search, before, filter } = query.filters
  const items = feed.items.filter((item) => visibleIn(item, filter))
  const unreachable = me !== null && !recipientsFor(people, me).length
  return (
    <>
      {items.length > 0 ? (
        <Rows items={items} href={({ id }) => sharedThreadPath(space.path, id, { preview: me === null, ...query.filters })} />
      ) : (
        <Empty>
          {emptyText({ search, filter, preview: me === null, unreachable })}
          {unreachable && space.manager && (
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
