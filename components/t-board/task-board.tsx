'use client'

import { use, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  CircleCheckBig,
  Columns3,
  Folder,
  FolderKanban,
  Link2,
  List,
  ListChecks,
  MessageSquarePlus,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { viaPerson } from '@/lib/mentions'
import { compareTasks, concerns, mine, needsDecision, overdue, projectsOf, progressOf } from '@/lib/tasks/overview'
import { projectPath } from '@/lib/channels/routes'
import { isFinished, LANES, laneFor, TASK_STATE, type TaskState } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AuthorAvatar, useActor } from './author'
import { Choice } from './choice'
import { useDates } from './dates'
import { useEnvironment } from './environment'
import { useRoute, VIEWS } from './navigation'
import { MenuButton, useOverlays } from './overlays'
import { TaskCard } from './task-card'
import { TasksSkeleton } from './skeletons'
import { copyLink, Empty, ErrorNote, More } from './ui'
import { useMedia } from './use-media'
import { useTasks, WorkspaceDirectory } from './workspace-data'

const STATE_FILTERS = ['ready', 'claimed', 'waiting', 'blocked', 'failed'] as const satisfies readonly TaskState[]
type StateFilter = (typeof STATE_FILTERS)[number]
const byState = <S extends StateFilter>(state: S) => [state, TASK_STATE[state].plural] as const

const filters = [
  ['all', 'Tutti'],
  ['open', 'Aperti'],
  ['mine', 'Assegnati a me'],
  ['agents', 'I miei agenti'],
  byState('ready'),
  byState('claimed'),
  byState('waiting'),
  byState('blocked'),
  ['decision', 'Da decidere'],
  ['overdue', 'In ritardo'],
  ['urgent', 'Urgenti'],
  byState('failed'),
  ['done', 'Chiusi'],
] as const
type Filter = (typeof filters)[number][0]

function isStateFilter(filter: Filter): filter is StateFilter {
  return (STATE_FILTERS as readonly string[]).includes(filter)
}

function matches(task: ChatTask, filter: Filter, viewer: string, today: string) {
  if (isStateFilter(filter)) return task.state === filter
  switch (filter) {
    case 'open':
      return !isFinished(task.state) || needsDecision(task)
    case 'mine':
      return concerns(task, viewer) && !isFinished(task.state)
    case 'agents':
      return !isFinished(task.state) && (task.assignee?.via === viewer || task.workingBy?.via === viewer)
    case 'decision':
      return needsDecision(task)
    case 'overdue':
      return overdue(task, today)
    case 'urgent':
      return task.priority === 'urgent' && !isFinished(task.state)
    case 'done':
      return laneFor(task.state).id === 'closed'
    case 'all':
      return true
  }
}

export function TaskBoard() {
  const { viewer, today: localDay } = useEnvironment()
  const { dueDay } = useDates()
  const { channel, view, actor: persona, project: progetto, go, thread } = useRoute()
  const { create, writeTo } = useOverlays()
  const directory = use(WorkspaceDirectory)
  const actor = useActor(persona ?? '')
  const personal = VIEWS[view].tasks === 'mine'
  const inChannel = VIEWS[view].tasks === 'channel'
  const [scope, setScope] = useState('')
  const wide = useMedia(thread ? '(min-width: 1740px)' : '(min-width: 1152px)')
  const [preferred, setLayout] = useState<'list' | 'kanban' | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(personal ? 'open' : 'all')
  const [person, setPerson] = useState('')
  const [project, setProject] = useState('')
  const [extra, setExtra] = useState(false)
  const list = useTasks(inChannel ? channel : scope, progetto ?? undefined)
  const today = localDay ?? ''
  const tasks = (list.denied ? [] : list.items).filter(
    (task) => (!personal || mine(task, viewer)) && (!persona || concerns(task, persona)) && (!progetto || task.project === progetto),
  )
  const projects = projectsOf(tasks)
  const related = new Set(tasks.flatMap((task) => [task.assignee?.handle, task.workingBy?.handle]).filter(Boolean))
  const visible = tasks
    .filter((task) => {
      if (person && !(person === '*' ? !task.assignee && !task.workingBy : concerns(task, person))) return false
      if (project && task.project !== project) return false
      if (!matches(task, filter, viewer, today)) return false
      return [task.text, task.project, task.assignee?.handle, task.workingBy?.handle, task.result, task.blocked?.reason, task.channel].some(
        (value) => value?.toLocaleLowerCase('it').includes(query.trim().toLocaleLowerCase('it')),
      )
    })
    .sort(compareTasks)
  const multipleLanes = new Set(visible.map((task) => laneFor(task.state).id)).size > 1
  const layout = preferred ?? (!personal && wide && multipleLanes ? 'kanban' : 'list')
  const activeFilters = query || person || project || scope || filter !== 'all'
  const overview = !personal && !inChannel && !persona && !progetto
  const heading = personal ? (
    'Il mio lavoro'
  ) : persona ? (
    <>
      <span className="max-sm:sr-only">Task di </span>
      {actor?.name ?? persona}
    </>
  ) : (
    progetto || 'Progetti'
  )
  const newTask = () =>
    create({
      channel: inChannel ? channel : scope || tasks[0]?.channel || channel,
      project: progetto || project || undefined,
      assignee: personal ? viewer : actor?.canWrite !== false && persona ? persona : undefined,
    })
  const reset = () => {
    setScope('')
    setPerson('')
    setProject('')
    setFilter('all')
    setQuery('')
  }
  return (
    <>
      {!inChannel && (
        <header className="panel-header">
          <MenuButton />
          {persona || progetto ? (
            <button className="icon-btn" type="button" aria-label="Tutti i progetti" onClick={() => go('progetti')}>
              <ChevronLeft />
            </button>
          ) : personal ? (
            <ListChecks className="size-5 shrink-0 text-muted-foreground" />
          ) : (
            <FolderKanban className="size-5 shrink-0 text-muted-foreground" />
          )}
          {actor && <AuthorAvatar {...actor} size="sm" />}
          <h1 className="panel-title">{heading}</h1>
          {actor?.via && <span className="subtle hidden truncate sm:inline">{viaPerson(actor.via)}</span>}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {progetto && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Copia link al progetto"
                title="Copia link al progetto"
                onClick={() => void copyLink(projectPath(progetto))}
              >
                <Link2 />
              </button>
            )}
            {actor && actor.handle !== viewer && (
              <button
                type="button"
                className="button max-sm:px-2.5"
                aria-label={`Scrivi a @${actor.handle}`}
                title="Scrivi"
                onClick={() => writeTo(actor, scope || channel)}
              >
                <MessageSquarePlus />
                <span className="hidden sm:inline">Scrivi</span>
              </button>
            )}
            <button type="button" className="button primary max-sm:px-2.5" aria-label="Nuovo task" title="Nuovo task" onClick={newTask}>
              <Plus />
              <span className={actor || progetto ? 'hidden sm:inline' : ''}>Nuovo task</span>
            </button>
          </div>
        </header>
      )}
      <div className="scroll-pane @container">
        <div className="page space-y-5">
          {progetto && tasks.length > 0 && <ProjectStatus items={tasks} partial={list.more} />}
          {personal && (
            <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
              {(
                [
                  ['mine', 'Assegnati a me'],
                  ['agents', 'I miei agenti'],
                  ['decision', 'Da decidere'],
                  ['overdue', 'In ritardo'],
                ] as const
              ).map(([key, title]) => (
                <button
                  type="button"
                  key={key}
                  className={cn(
                    'flex flex-col gap-1 rounded-xl border p-3.5 text-left hover:bg-muted',
                    filter === key && 'border-primary/40 bg-accent/70',
                  )}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(filter === key ? 'open' : key)}
                >
                  <span className="text-[13px] text-muted-foreground">{title}</span>
                  <span className="text-[23px] leading-7 font-semibold tracking-tight tabular-nums">
                    {list.loading ? '–' : tasks.filter((task) => matches(task, key, viewer, today)).length}
                    {list.more && '+'}
                  </span>
                </button>
              ))}
            </div>
          )}
          {overview && projects.length > 0 && (
            <section aria-label="Progetti" className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
              {projects.map(({ name, total, done, progress, blocked, nextDue }) => (
                <button
                  className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-left shadow-[0_1px_3px_#16214308] hover:border-primary/35 hover:bg-accent/20"
                  type="button"
                  key={name}
                  onClick={() => go('progetti', { project: name })}
                >
                  <span className="flex items-center gap-2 text-[15px] font-semibold">
                    <Folder size={17} className="shrink-0 text-primary" />
                    <span className="truncate">{name}</span>
                    <span className="ml-auto text-[13px] font-medium tabular-nums text-muted-foreground">{progress}%</span>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: progress + '%' }} />
                  </span>
                  <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
                    <span>
                      {done} di {total} completati
                    </span>
                    {blocked > 0 ? (
                      <span className="ml-auto font-medium text-destructive">{blocked} da verificare</span>
                    ) : (
                      nextDue && (
                        <time
                          dateTime={nextDue}
                          title="Prossima scadenza"
                          className={cn('ml-auto inline-flex items-center gap-1', nextDue < today && 'font-medium text-destructive')}
                        >
                          <CalendarDays size={13} />
                          {dueDay(nextDue)}
                        </time>
                      )
                    )}
                  </span>
                </button>
              ))}
            </section>
          )}
          {actor?.canWrite === false && <p className="subtle">Agente in sola lettura</p>}
          <div className="space-y-2.5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 @xl:flex">
              <label className="col-span-3 flex h-10 min-w-0 flex-1 @xl:h-9 items-center gap-2 rounded-lg border px-2.5 focus-within:border-primary @2xl:max-w-[290px]">
                <Search size={15} className="shrink-0 text-muted-foreground" />
                <input
                  className="min-w-0 flex-1 text-[13px] outline-none focus-visible:outline-none"
                  type="search"
                  aria-label="Filtra task"
                  placeholder="Filtra task…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <Choice
                label="Stato e priorità"
                value={filter}
                onChange={(value) => setFilter(value as Filter)}
                compact className="@xl:w-[165px]"
                items={filters.map(([value, label]) => ({ value, label }))}
              />
              <button
                type="button"
                className={cn('button h-full px-3', (extra || person || project || scope) && 'border-primary/25 bg-accent text-primary')}
                aria-pressed={extra}
                aria-label="Altri filtri"
                title="Altri filtri"
                onClick={() => setExtra(!extra)}
              >
                <SlidersHorizontal />
              </button>
              <div className="ml-auto flex h-full rounded-lg bg-muted p-0.5">
                <button
                  type="button"
                  className="filter-btn"
                  title="Elenco"
                  aria-label="Elenco"
                  aria-pressed={layout === 'list'}
                  onClick={() => setLayout('list')}
                >
                  <List />
                </button>
                <button
                  type="button"
                  className="filter-btn"
                  title="Kanban"
                  aria-label="Kanban"
                  aria-pressed={layout === 'kanban'}
                  onClick={() => setLayout('kanban')}
                >
                  <Columns3 />
                </button>
              </div>
            </div>
            {(extra || list.first?.channelRequired) && (
              <div className="flex flex-wrap gap-2">
                {!inChannel && (
                  <Choice
                    compact className="min-w-40 flex-1"
                    label="Filtra per canale"
                    value={scope}
                    onChange={(value) => {
                      setScope(value)
                      setPerson('')
                      setProject('')
                    }}
                    items={[
                      { value: '', label: 'Tutti i canali' },
                      ...(directory?.channels ?? []).map(({ path }) => ({ value: path, label: '#' + path })),
                    ]}
                  />
                )}
                {!persona && (
                  <Choice
                    compact className="min-w-44 flex-1"
                    label="Filtra per responsabile"
                    value={person}
                    onChange={setPerson}
                    items={[
                      { value: '', label: 'Tutti i responsabili' },
                      { value: '*', label: 'Da assegnare' },
                      ...(directory?.actors ?? [])
                        .filter((actor) => related.has(actor.handle))
                        .map((actor) => ({
                          value: actor.handle,
                          label: actor.name + (actor.via ? ' ' + viaPerson(actor.via) : ''),
                          icon: <AuthorAvatar {...actor} size="xs" />,
                        })),
                    ]}
                  />
                )}
                {!progetto && (
                  <Choice
                    compact className="min-w-40 flex-1"
                    label="Filtra per progetto"
                    value={project}
                    onChange={setProject}
                    items={[{ value: '', label: 'Tutti i progetti' }, ...projects.map(({ name }) => ({ value: name, label: name }))]}
                  />
                )}
                {activeFilters && (
                  <button type="button" onClick={reset} className="filter-btn ml-auto" aria-label="Azzera filtri">
                    <X />
                    Azzera filtri
                  </button>
                )}
              </div>
            )}
          </div>
          {list.more && <p className="subtle">Risultati parziali · {list.items.length} task caricati</p>}
          {list.loading ? (
            <TasksSkeleton layout={layout} />
          ) : list.denied ? (
            <ErrorNote error="Canale non disponibile." />
          ) : list.first?.channelRequired ? (
            <p className="subtle">Canale richiesto</p>
          ) : visible.length ? (
            layout === 'list' ? (
              <div className="divide-y border-y">
                {visible.map((task) => (
                  <TaskCard task={task} key={task.id} row />
                ))}
              </div>
            ) : (
              <Kanban tasks={visible} />
            )
          ) : (
            !list.failed && (
              <div className="pt-[5vh]">
                <Empty
                  icon={CircleCheckBig}
                  title={tasks.length || list.more ? 'Nessun task corrispondente' : personal ? 'Sei in pari' : 'Nessun task'}
                  action={
                    activeFilters && tasks.length ? (
                      <button type="button" className="button" onClick={reset}>
                        Azzera filtri
                      </button>
                    ) : (
                      <button type="button" className="button primary" onClick={newTask}>
                        <Plus />
                        Nuovo task
                      </button>
                    )
                  }
                />
              </div>
            )
          )}
          <More list={list} label="Carica altri task" />
        </div>
      </div>
    </>
  )
}

function ProjectStatus({ items, partial }: { items: ChatTask[]; partial: boolean }) {
  const { done, total, blocked, progress } = progressOf(items)
  const people = Array.from(
    new Map(
      items.flatMap(({ workingBy, assignee }) => {
        const person = workingBy ?? assignee
        return person ? [[person.handle, person] as const] : []
      }),
    ).values(),
  )
  return (
    <div className="flex items-center gap-5">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]">
          <span className="font-medium tabular-nums">
            {done} di {total} completati{partial && ' · parziale'}
          </span>
          {blocked > 0 && <span className="font-medium text-destructive">{blocked} da verificare</span>}
          <span className="ml-auto font-medium tabular-nums text-muted-foreground">{progress}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-muted" role="progressbar" aria-label="Avanzamento" aria-valuenow={progress}>
          <div
            className={cn('h-full rounded-full transition-[width]', progress === 100 ? 'bg-emerald-500' : 'bg-primary')}
            style={{ width: progress + '%' }}
          />
        </div>
      </div>
      {people.length > 0 && (
        <div className="hidden shrink-0 -space-x-1.5 @md:flex">
          {people.slice(0, 5).map((person) => (
            <span key={person.handle} title={`@${person.handle}`}>
              <AuthorAvatar {...person} size="sm" className="ring-2 ring-white" />
            </span>
          ))}
          {people.length > 5 && (
            <span className="grid size-6 place-items-center rounded-full bg-muted text-xs ring-2 ring-white">+{people.length - 5}</span>
          )}
        </div>
      )}
    </div>
  )
}

function Kanban({ tasks }: { tasks: ChatTask[] }) {
  return (
    <div className="flex snap-x items-start gap-3 overflow-x-auto pb-4 @4xl:grid @4xl:grid-cols-4">
      {LANES.map(({ id, name, tone }) => {
        const items = tasks.filter((task) => laneFor(task.state).id === id)
        return (
          <section
            key={id}
            className="min-h-36 w-[min(77vw,258px)] min-w-0 shrink-0 snap-start space-y-2.5 rounded-2xl bg-[#f5f6fa] p-2.5 @4xl:w-auto"
          >
            <h2 className="flex items-center gap-2 px-1.5 py-1 text-sm font-semibold">
              <span className={cn('size-2 rounded-full', tone)} />
              {name}
              <span className="ml-auto text-[12px] font-medium text-muted-foreground tabular-nums">{items.length}</span>
            </h2>
            {items.length ? (
              items.map((task) => <TaskCard key={task.id} task={task} />)
            ) : (
              <p className="rounded-xl border border-dashed py-5 text-center text-xs text-muted-foreground">Nessun task</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
