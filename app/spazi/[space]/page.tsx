import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowRight, ChevronRight, ClipboardList, Eye, PenLine, Search, X } from 'lucide-react'
import { Composer } from '@/components/spaces/composer'
import { KeepCurrent } from '@/components/spaces/controls'
import { Frame, heading, link, Panel, subheading } from '@/components/spaces/frame'
import { Directory, introduction, Lookup, Welcome } from '@/components/spaces/people'
import { Empty, Rows } from '@/components/spaces/rows'
import { ThreadPanel } from '@/components/spaces/thread'
import { isStalePage } from '@/lib/api-route'
import { asBoardError } from '@/lib/board/errors'
import { pool } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { listAuthorizedClients } from '@/lib/mcp/clients'
import { spaceReturn } from '@/lib/spaces/navigation'
import { requireOnboardedUser } from '@/lib/session'
import { spaceFor } from '@/lib/spaces/access'
import { humanActor } from '@/lib/spaces/actor'
import { participants, webName } from '@/lib/spaces/directory'
import { activity, FILTERS, sharedThread, visibleIn, type Filter } from '@/lib/spaces/feed'
import { spacePath } from '@/lib/spaces/model'
import { validProject } from '@/lib/tasks/labels'

export const metadata = { title: 'Richieste — T-Board' }
type Query = Record<string, string | string[] | undefined>

export default async function SpacePage({ params, searchParams }: { params: Promise<{ space: string }>; searchParams: Promise<Query> }) {
  const [{ space: path }, query] = await Promise.all([params, searchParams])
  const target = spaceReturn({ spazio: path, thread: query.thread })
  if (!target) notFound()
  const me = await requireOnboardedUser(target.query)
  const field = (key: string) => (typeof query[key] === 'string' ? query[key].trim() : '')
  const original = await spaceFor(pool, me.userId, path)
  if (!original) notFound()
  const actor = await humanActor(me, path)
  const preview = original.manager && field('anteprima') === '1'
  const space = preview ? { ...original, side: 'client' as const, manager: false, contact: false, welcomed: false } : original
  const url = spacePath(path)
  const directory = field('vista') === 'persone'
  const thread = field('thread')
  const [contacts, clients] = await Promise.all([participants(original, actor.identities), listAuthorizedClients(me.userId)])
  const people = contacts.map((person) => (person.via ? { ...person, name: webName(person.name) } : person))
  const own = clients.filter((client) => client.spacePath === path)
  const connected = people.some((p) => p.via === me.handle)
  const connection = connected ? 'seen' : own.some((c) => c.enabled) ? 'consent' : own.length ? 'waiting' : 'new'
  const filter = Object.hasOwn(FILTERS, field('filtro')) ? (field('filtro') as Filter) : 'all'
  const project = validProject(field('progetto')) ? field('progetto') : ''
  const q = field('q').slice(0, 200)
  const before = field('prima')
  const current = new URLSearchParams()
  if (preview) current.set('anteprima', '1')
  if (q.length >= 2) current.set('q', q)
  if (before) current.set('prima', before)
  if (project) current.set('progetto', project)
  if (filter !== 'all') current.set('filtro', filter)
  function destination(update: Record<string, string> = {}) {
    const next = new URLSearchParams(current)
    for (const [name, value] of Object.entries(update)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    return url + (next.size ? '?' + next.toString() : '')
  }
  async function main() {
    if (directory) return <Directory space={space} people={people} preview={preview} viewer={me.handle} />
    if (thread) {
      const loaded = await sharedThread(actor, thread, field('dopo') || undefined)
      if (!loaded) notFound()
      return (
        <ThreadPanel
          actor={actor}
          people={people}
          thread={loaded}
          preview={preview}
          back={destination()}
          discuss={field('interno') === '1'}
          fromInside={field('risposta') === '1'}
        />
      )
    }
    const recover = () => redirect(destination({ prima: '', pagina: 'scaduta' }))
    if (before.length > MAX_CURSOR) recover()
    const feed = await activity(actor, { q: q.length >= 2 ? q : undefined, before: before || undefined, project: project || undefined }).catch(
      (error) => {
        if (before && (isStalePage(error) || asBoardError(error)?.status === 400)) return recover()
        throw error
      },
    )
    const recipients = people.filter((p) => p.canWrite && p.handle !== me.handle)
    const { first } = introduction(space, people)
    const recipient = field('a') ? recipients.find((p) => p.handle === field('a')) : first
    const write = field('scrivi')
    const sense = write === 'incarico' ? 'assign' : 'post'
    const compose = recipients.length > 0 && !preview && ['messaggio', 'incarico'].includes(write)
    const unfiltered = !q && !before && !project && filter === 'all' && field('pagina') !== 'scaduta'
    const empty = unfiltered && !feed.items.length && !feed.older
    const welcome =
      preview ||
      (!space.welcomed &&
        (space.side === 'client' || !first) &&
        !compose &&
        unfiltered &&
        !feed.items.some((row) => row.createdBy === me.handle || people.some((p) => p.handle === row.createdBy && p.via === me.handle)))
    const items = feed.items.filter((item) => visibleIn(item, filter))
    const projects = Array.from(new Set(feed.items.map((row) => row.project).filter(Boolean)))
    const params = current.toString()
    const standalone = welcome && empty
    const suggest = space.side === 'client' && (field('esempio') === '1' || (sense === 'assign' && !space.welcomed))
    const greeting = welcome && (
      <Welcome people={people} space={space} name={me.firstName} preview={preview} connection={connection} standalone={standalone} />
    )
    if (standalone) return <div className="mx-auto max-w-4xl">{greeting}</div>
    return (
      <div className="space-y-6">
        {field('pagina') === 'scaduta' && (
          <p role="status" className="rounded-xl border bg-white p-4 text-sm">
            La pagina richiesta è scaduta.
          </p>
        )}
        {greeting}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-5">
            {compose && (
              <Composer
                key={[me.handle, space.id, sense, recipient?.handle].join('/')}
                space={space}
                viewer={me.handle}
                mode={sense}
                to={recipient?.handle}
                recipients={recipients}
                suggestion={suggest ? space.example : undefined}
                close={destination()}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {welcome ? <h2 className={subheading}>In arrivo</h2> : <h1 className={heading}>In arrivo</h1>}
                {!preview && <KeepCurrent path={path} />}
              </div>
              {recipients.length > 0 && !preview && !compose && (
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
              )}
            </div>
            <Panel>
              {!empty && (
                <div className="space-y-3 border-b p-4 sm:px-5">
                  <form action={url} className="flex items-center gap-2" role="search">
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
                      .map((f) => {
                        const count = feed.items.filter((row) => visibleIn(row, f)).length
                        return (
                          <Link
                            key={f}
                            prefetch={false}
                            aria-current={f === filter ? 'page' : undefined}
                            href={destination({ filtro: f === 'all' ? '' : f, prima: '', progetto: '' })}
                            className="flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium text-secondary-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-primary"
                          >
                            {FILTERS[f]}
                            {f === 'decision' && count > 0 && <span className="rounded-md bg-primary px-1.5 text-xs text-white">{count}</span>}
                          </Link>
                        )
                      })}
                  </nav>
                  {filter === 'projects' && (
                    <nav aria-label="Progetti" className="flex flex-wrap items-center gap-2">
                      {projects.map((name) => (
                        <Link className="button small" key={name} href={destination({ progetto: name, prima: '' })}>
                          {name}
                        </Link>
                      ))}
                    </nav>
                  )}
                  {project && (
                    <Link className={link} href={destination({ progetto: '', prima: '' })}>
                      {project} <X size={14} />
                    </Link>
                  )}
                </div>
              )}
              {items.length > 0 ? (
                <Rows
                  items={preview ? items.map((row) => ({ ...row, decision: false, unread: false })) : items}
                  directory={people}
                  back={params ? '&' + params : ''}
                />
              ) : (
                <Empty>
                  {q
                    ? 'Nessun risultato in questa pagina.'
                    : filter !== 'all'
                      ? 'Nessuna richiesta.'
                      : preview
                        ? 'La cronologia è vuota.'
                        : recipients.length
                          ? 'Nessuna richiesta.'
                          : 'Nessun destinatario disponibile.'}
                  {!preview && !recipients.length && space.manager && (
                    <Link className={'ml-1 ' + link} href={url + '/accessi'}>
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
            </Panel>
          </div>
          <aside>
            <Lookup space={space} people={people} preview={preview} />
          </aside>
        </div>
      </div>
    )
  }
  const content = await main()
  await actor.live()
  return (
    <Frame preview={preview} space={space} view={directory ? 'people' : 'inbox'} me={me}>
      {preview && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222c50] px-4 py-3 text-sm text-white">
          <span className="flex items-center gap-2">
            <Eye size={16} />
            Anteprima cliente · sola lettura
          </span>
          <Link className="font-semibold underline" href={url + '/accessi'}>
            Torna agli accessi
          </Link>
        </div>
      )}
      {content}
    </Frame>
  )
}
