'use client'

import { useRouter } from 'next/navigation'
import { Suspense, use, useState } from 'react'
import {
  CalendarDays,
  CircleCheckBig,
  Columns3,
  Folder,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { nameVia } from '@/lib/mentions'
import { compareTasks, concerns, mine, needsDecision, overdue, projectsOf, progressOf } from '@/lib/tasks/overview'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { channelTasksPath, projectPath } from '@/lib/channels/routes'
import type { TasksPage } from '@/lib/tasks/queries'
import { isFinished, LANES, laneFor, TASK_STATE, type TaskState } from '@/lib/tasks/state'
import type { ChatTask, Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'
import { DirectoryChannelSelect } from './channel-select'
import { Choice } from './choice'
import { useDates } from './dates'
import { IntentLink } from './sidebar-nav'
import { KANBAN, KANBAN_LANE, KANBAN_WIDTH, ROW_LIST } from './row-layout'
import { TaskCard } from './task-card'
import { NewTaskButton } from './task-composer'
import { Empty } from './empty'
import { useWideEnough } from './use-wide-enough'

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

export type TaskBoardMode =
  | { kind: 'channel'; channel: string }
  | { kind: 'mine' }
  | { kind: 'all' }
  | { kind: 'project'; project: string }
  | { kind: 'person'; actor: WorkspaceActor }

interface TaskBoardProps {
  mode: TaskBoardMode
  base: string
  tasks: TasksPage
  viewer: string
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
}

export function TaskBoard({ mode, base, tasks: page, viewer, actors, directory }: TaskBoardProps) {
  const { today: localDay, dueDay } = useDates()
  const today = localDay ?? ''
  const inChannel = mode.kind === 'channel'
  const personal = mode.kind === 'mine'
  const actor = mode.kind === 'person' ? mode.actor : undefined
  const persona = actor?.handle ?? null
  const progetto = mode.kind === 'project' ? mode.project : null
  const router = useRouter()
  const [scope, setScope] = useState('')
  const [pane, wide] = useWideEnough(KANBAN_WIDTH)
  const [preferred, setLayout] = useState<'list' | 'kanban' | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(personal ? 'open' : 'all')
  const [person, setPerson] = useState('')
  const [project, setProject] = useState('')
  const [extra, setExtra] = useState(false)
  const more = Boolean(page.next)
  const tasks = page.items.filter(
    (task) => (!personal || mine(task, viewer)) && (!persona || concerns(task, persona)) && (!scope || task.channel === scope),
  )
  const projects = projectsOf(tasks)
  const related = new Set(tasks.flatMap((task) => [task.assignee, task.workingBy]).flatMap((actor) => (actor ? [actor.handle] : [])))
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
  const channel = inChannel ? mode.channel : scope || tasks[0]?.channel || HOME_CHANNEL
  const newTask = {
    seed: {
      channel,
      project: progetto || project || undefined,
      assignee: personal ? viewer : actor?.canWrite !== false && persona ? persona : undefined,
    },
    directory,
    base,
    tasks: inChannel ? page : undefined,
  }
  const reset = () => {
    setScope('')
    setPerson('')
    setProject('')
    setFilter('all')
    setQuery('')
  }
  return (
    <div className="scroll-pane @container" ref={pane}>
      <div className="page space-y-5">
        {progetto && tasks.length > 0 && <ProjectStatus items={tasks} partial={more} />}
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
                  {tasks.filter((task) => matches(task, key, viewer, today)).length}
                  {more && '+'}
                </span>
              </button>
            ))}
          </div>
        )}
        {overview && projects.length > 0 && (
          <section aria-label="Progetti" className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
            {projects.map(({ name, total, done, progress, blocked, nextDue }) => (
              <IntentLink
                className={cn(
                  'block min-w-0 space-y-3 rounded-xl border bg-card p-4 text-left shadow-[0_1px_3px_#16214308]',
                  'hover:border-primary/35 hover:bg-accent/20',
                )}
                key={name}
                href={projectPath(name)}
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
              </IntentLink>
            ))}
          </section>
        )}
        {actor?.canWrite === false && <p className="subtle">Agente in sola lettura</p>}
        <div className="space-y-2.5">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 @xl:flex">
            <label
              className={cn(
                'col-span-3 flex h-10 min-w-0 flex-1 @xl:h-9 items-center gap-2 rounded-lg border px-2.5',
                'focus-within:border-primary @2xl:max-w-[290px]',
              )}
            >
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
              compact
              className="@xl:w-[165px]"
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
          {extra && (
            <div className="flex flex-wrap gap-2">
              {!inChannel && (
                <DirectoryChannelSelect
                  directory={directory}
                  compact
                  className="min-w-40 flex-1"
                  label="Filtra per canale"
                  all="Tutti i canali"
                  value={scope}
                  onChange={(value) => {
                    setScope(value)
                    setPerson('')
                    setProject('')
                  }}
                />
              )}
              {!persona && (
                <Suspense fallback={<PersonFilter people={[]} value={person} onChange={setPerson} disabled />}>
                  <RelatedPeople actors={actors} related={related} value={person} onChange={setPerson} />
                </Suspense>
              )}
              {!progetto && (
                <Choice
                  compact
                  className="min-w-40 flex-1"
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
        {more && <p className="subtle">Risultati parziali · {page.items.length} task caricati</p>}
        {page.channelRequired ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="subtle">Canale richiesto</p>
            <DirectoryChannelSelect
              directory={directory}
              compact
              className="min-w-40"
              label="Scegli un canale"
              value=""
              onChange={(value) => router.push(channelTasksPath(value))}
            />
          </div>
        ) : visible.length ? (
          layout === 'list' ? (
            <div className={ROW_LIST}>
              {visible.map((task) => (
                <TaskCard task={task} key={task.id} base={base} row showChannel={!inChannel} showProject={!progetto} />
              ))}
            </div>
          ) : (
            <Kanban tasks={visible} base={base} showChannel={!inChannel} showProject={!progetto} />
          )
        ) : (
          <div className="pt-[5vh]">
            <Empty
              icon={CircleCheckBig}
              title={tasks.length || more ? 'Nessun task corrispondente' : personal ? 'Sei in pari' : 'Nessun task'}
              action={
                activeFilters && tasks.length ? (
                  <button type="button" className="button" onClick={reset}>
                    Azzera filtri
                  </button>
                ) : (
                  <NewTaskButton {...newTask} className="button primary">
                    <Plus />
                    Nuovo task
                  </NewTaskButton>
                )
              }
            />
          </div>
        )}
      </div>
    </div>
  )
}

interface PersonFilterProps {
  value: string
  onChange: (value: string) => void
}

function RelatedPeople({ actors, related, ...filter }: PersonFilterProps & { actors: Promise<WorkspaceActor[]>; related: Set<string> }) {
  return <PersonFilter {...filter} people={use(actors).filter((actor) => related.has(actor.handle))} />
}

function PersonFilter({ people, value, onChange, disabled }: PersonFilterProps & { people: WorkspaceActor[]; disabled?: boolean }) {
  return (
    <Choice
      compact
      className="min-w-44 flex-1"
      label="Filtra per responsabile"
      value={value}
      onChange={onChange}
      disabled={disabled}
      items={[
        { value: '', label: 'Tutti i responsabili' },
        { value: '*', label: 'Da assegnare' },
        ...people.map((actor) => ({ value: actor.handle, label: nameVia(actor), icon: <Avatar {...actor} size="xs" /> })),
      ]}
    />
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
              <Avatar {...person} size="sm" className="ring-2 ring-white" />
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

interface KanbanProps {
  tasks: ChatTask[]
  base: string
  showChannel: boolean
  showProject: boolean
}

function Kanban({ tasks, base, showChannel, showProject }: KanbanProps) {
  return (
    <div className={KANBAN}>
      {LANES.map(({ id, name, tone }) => {
        const items = tasks.filter((task) => laneFor(task.state).id === id)
        return (
          <section key={id} className={KANBAN_LANE}>
            <h2 className="flex items-center gap-2 px-1.5 py-1 text-sm font-semibold">
              <span className={cn('size-2 rounded-full', tone)} />
              {name}
              <span className="ml-auto text-[12px] font-medium text-muted-foreground tabular-nums">{items.length}</span>
            </h2>
            {items.length ? (
              items.map((task) => <TaskCard key={task.id} task={task} base={base} showChannel={showChannel} showProject={showProject} />)
            ) : (
              <p className="rounded-xl border border-dashed py-5 text-center text-xs text-muted-foreground">Nessun task</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
