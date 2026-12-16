import Link from 'next/link'
import { Suspense } from 'react'
import { ArrowRight, ChevronRight, ClipboardList, PenLine, Search, X } from 'lucide-react'
import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { listAuthorizedClients } from '@/lib/mcp/clients'
import type { SessionMember } from '@/lib/session'
import { FILTERS, visibleIn, type activity, type Filter } from '@/lib/spaces/feed'
import { spacePath, type Participant, type Space } from '@/lib/spaces/model'
import { Composer } from './composer'
import { KeepCurrent } from './controls'
import { heading, link, Panel, subheading } from './frame'
import { introduction, Lookup, Welcome } from './people'
import { Empty, Rows } from './rows'
import { RequestRowsSkeleton } from './skeletons'

interface RequestsProps {
  me: SessionMember
  space: Space
  preview: boolean
  people: Promise<Participant[]>
  feed: ReturnType<typeof activity>
  destination: (update?: Record<string, string>) => string
  back: string
  query: {
    q: string
    before: string
    project: string
    filter: Filter
    expired: boolean
    write?: 'assign' | 'post'
    to: string
    example: boolean
  }
}

const recipientsFor = (people: Participant[], me: SessionMember) => people.filter((p) => p.canWrite && p.handle !== me.handle)

async function welcome({ me, space, preview, query, ...data }: RequestsProps) {
  const { q, before, project, filter, expired, write } = query
  const unfiltered = !q && !before && !project && filter === 'all' && !expired
  if (!preview && (space.welcomed || !unfiltered)) return null
  const [people, feed, clients] = await Promise.all([data.people, data.feed, listAuthorizedClients(me.userId)])
  const compose = write && recipientsFor(people, me).length > 0
  const mine = people.filter((person) => person.via === me.handle)
  const started = feed.items.some((row) => row.createdBy === me.handle || mine.some((person) => person.handle === row.createdBy))
  if (!preview && (compose || started || (space.side === 'studio' && introduction(space, people).first))) return null
  const own = clients.filter((client) => client.spacePath === space.path)
  const connection = mine.length ? 'seen' : own.some((client) => client.enabled) ? 'consent' : own.length ? 'waiting' : 'new'
  const standalone = unfiltered && !feed.items.length && !feed.older
  return {
    standalone,
    greeting: (
      <Welcome people={people} space={space} name={me.firstName} preview={preview} connection={connection} standalone={standalone} />
    ),
  }
}

export async function Requests(props: RequestsProps) {
  const { space, preview, query } = props
  const first = await welcome(props)
  if (first?.standalone) return <div className="mx-auto max-w-4xl">{first.greeting}</div>
  return (
    <div className="space-y-6">
      {query.expired && (
        <p role="status" className="rounded-xl border bg-white p-4 text-sm">
          La pagina richiesta è scaduta.
        </p>
      )}
      {first?.greeting}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          {query.write && (
            <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
              <NewRequest {...props} mode={query.write} />
            </Suspense>
          )}
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {first ? <h2 className={subheading}>In arrivo</h2> : <h1 className={heading}>In arrivo</h1>}
              {!preview && <KeepCurrent path={space.path} />}
            </div>
            {!preview && !query.write && (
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
        </div>
        <aside>
          <Suspense fallback={<Skeleton className="h-56 rounded-2xl" />}>
            <Contacts {...props} />
          </Suspense>
        </aside>
      </div>
    </div>
  )
}

async function NewRequest({ me, space, query, destination, mode, ...data }: RequestsProps & { mode: 'assign' | 'post' }) {
  const people = await data.people
  const recipients = recipientsFor(people, me)
  if (!recipients.length) return null
  const recipient = query.to ? recipients.find((p) => p.handle === query.to) : introduction(space, people).first
  const suggest = space.side === 'client' && (query.example || (mode === 'assign' && !space.welcomed))
  return (
    <Composer
      key={[me.handle, space.id, mode, recipient?.handle].join('/')}
      space={space}
      viewer={me.handle}
      mode={mode}
      to={recipient?.handle}
      recipients={recipients}
      suggestion={suggest ? space.example : undefined}
      close={destination()}
    />
  )
}

async function WriteLinks({ me, destination, people }: RequestsProps) {
  if (!recipientsFor(await people, me).length) return null
  return (
    <div className="flex flex-wrap gap-2">
      <Link className="button" href={destination({ scrivi: 'messaggio' }) + '#scrivi'}>
        <PenLine />
        Scrivi
      </Link>
      <Link className="button primary" href={destination({ scrivi: 'incarico' }) + '#scrivi'}>
        <ClipboardList />
        Affida un incarico
      </Link>
    </div>
  )
}

function Toolbar({ space, preview, query, feed, destination }: RequestsProps) {
  const { q, filter, project } = query
  return (
    <div className="space-y-3 border-b p-4 sm:px-5">
      <form action={spacePath(space.path)} className="flex items-center gap-2" role="search">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
          <Search aria-hidden size={17} className="shrink-0" />
          <input
            aria-label="Cerca in Richieste"
            type="search"
            name="q"
            key={q}
            defaultValue={q}
            className="min-h-9 min-w-0 flex-1 rounded px-1 text-[15px] text-foreground placeholder:text-muted-foreground"
            placeholder="Cerca in Richieste"
            maxLength={200}
            minLength={2}
          />
        </label>
        {preview && <input type="hidden" name="anteprima" value="1" />}
        {filter !== 'all' && <input type="hidden" name="filtro" value={filter} />}
        {project && <input type="hidden" name="progetto" value={project} />}
        {q && (
          <Link className="icon-btn" href={destination({ q: '', prima: '' })} aria-label="Azzera ricerca">
            <X />
          </Link>
        )}
        <button className="button small">Cerca</button>
      </form>
      <nav className="flex flex-wrap gap-1" aria-label="Filtri richieste">
        {(Object.keys(FILTERS) as Filter[])
          .filter((f) => !preview || !['decision', 'mine'].includes(f))
          .map((f) => (
            <Link
              key={f}
              aria-current={f === filter ? 'page' : undefined}
              href={destination({ filtro: f === 'all' ? '' : f, prima: '', progetto: '' })}
              className="flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium text-secondary-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-primary"
            >
              {FILTERS[f]}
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
        <Link className={link} href={destination({ progetto: '', prima: '' })}>
          {project} <X size={14} />
        </Link>
      )}
    </div>
  )
}

async function DecisionCount({ feed }: Pick<RequestsProps, 'feed'>) {
  const count = (await feed).items.filter((row) => row.decision).length
  return count > 0 && <span className="rounded-md bg-primary px-1.5 text-xs text-white">{count}</span>
}

async function Projects({ feed, destination }: Pick<RequestsProps, 'feed' | 'destination'>) {
  const names = new Set((await feed).items.map((row) => row.project).filter(Boolean))
  return (
    <nav aria-label="Progetti" className="flex flex-wrap items-center gap-2">
      {Array.from(names, (name) => (
        <Link className="button small" key={name} href={destination({ progetto: name, prima: '' })}>
          {name}
        </Link>
      ))}
    </nav>
  )
}

async function List({ me, space, preview, query, destination, back, ...data }: RequestsProps) {
  const [people, feed] = await Promise.all([data.people, data.feed])
  const { q, before, filter } = query
  const items = feed.items.filter((item) => visibleIn(item, filter))
  const reachable = recipientsFor(people, me).length > 0
  return (
    <>
      {items.length > 0 ? (
        <Rows
          items={preview ? items.map((row) => ({ ...row, decision: false, unread: false })) : items}
          directory={people}
          back={back ? '&' + back : ''}
        />
      ) : (
        <Empty>
          {q
            ? 'Nessun risultato in questa pagina.'
            : filter !== 'all'
              ? 'Nessuna richiesta.'
              : preview
                ? 'La cronologia è vuota.'
                : reachable
                  ? 'Nessuna richiesta.'
                  : 'Nessun destinatario disponibile.'}
          {!preview && !reachable && space.manager && (
            <Link className={'ml-1 ' + link} href={spacePath(space.path) + '/accessi'}>
              Invita una persona <ArrowRight size={14} />
            </Link>
          )}
        </Empty>
      )}
      {(before || feed.older) && (
        <div className="flex justify-between gap-2 border-t p-4">
          {before && (
            <Link className={link} href={destination({ prima: '' })}>
              Più recenti
            </Link>
          )}
          {feed.older && (
            <Link className={'ml-auto ' + link} href={destination({ prima: feed.older })}>
              Precedenti <ChevronRight size={14} />
            </Link>
          )}
        </div>
      )}
    </>
  )
}

async function Contacts({ space, preview, people }: RequestsProps) {
  return <Lookup space={space} people={await people} preview={preview} />
}
