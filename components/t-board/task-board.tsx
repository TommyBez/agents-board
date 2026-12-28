'use client'

import { CircleCheckBig, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { HOME_CHANNEL } from '@/lib/channels/policy'
import { channelTasksPath } from '@/lib/spaces/routes'
import { compareTasks, concerns, mine, projectsOf } from '@/lib/tasks/overview'
import type { TasksPage } from '@/lib/tasks/queries'
import { LANES, laneFor } from '@/lib/tasks/state'
import type { ChatTask, Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DirectoryChannelSelect } from './channel-select'
import { useDates } from './dates'
import { Empty } from './empty'
import { KANBAN, KANBAN_LANE, KANBAN_WIDTH, ROW_LIST } from './row-layout'
import { TaskCard } from './task-card'
import { NewTaskButton } from './task-composer'
import type { TaskSeed } from './task-composer'
import { TaskFilterBar } from './task-filter-bar'
import type { TaskLayout } from './task-filter-bar'
import { isFiltering, matchesFilters, matchesStatus, NO_FILTERS } from './task-filters'
import type { StatusFilter, TaskFilters } from './task-filters'
import { ProjectCards, ProjectStatus } from './task-progress'
import type { ProjectOverview } from './task-progress'
import { useSpace } from './use-space'
import { useWideEnough } from './use-wide-enough'

export type TaskBoardMode =
  | { kind: 'channel'; channel: string }
  | { kind: 'mine' }
  | { kind: 'all' }
  | { kind: 'project'; project: string }
  | { kind: 'person'; actor: WorkspaceActor }

const belongsTo = (task: ChatTask, mode: TaskBoardMode, viewer: string) => {
  if (mode.kind === 'mine') {
    return mine(task, viewer)
  }
  return mode.kind !== 'person' || concerns(task, mode.actor.handle)
}

const seedAssignee = (mode: TaskBoardMode, viewer: string) => {
  if (mode.kind === 'mine') {
    return viewer
  }
  return mode.kind === 'person' && mode.actor.canWrite !== false ? mode.actor.handle : undefined
}

const seedFor = (mode: TaskBoardMode, { scope, project }: TaskFilters, tasks: ChatTask[], viewer: string): TaskSeed => ({
  channel: mode.kind === 'channel' ? mode.channel : scope || tasks[0]?.channel || HOME_CHANNEL,
  project: mode.kind === 'project' ? mode.project : project || undefined,
  assignee: seedAssignee(mode, viewer),
})

const involvedIn = (tasks: ChatTask[]) =>
  new Set(tasks.flatMap((task) => [task.assignee, task.workingBy]).flatMap((involved) => (involved ? [involved.handle] : [])))

const spansLanes = (tasks: ChatTask[]) => new Set(tasks.map((task) => laneFor(task.state).id)).size > 1

interface TaskBoardProps {
  mode: TaskBoardMode
  base: string
  tasks: TasksPage
  viewer: string
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
  readOnly: boolean
}

export const TaskBoard = ({ mode, base, tasks: page, viewer, actors, directory, readOnly }: TaskBoardProps) => {
  const { today: localDay } = useDates()
  const today = localDay ?? ''
  const inChannel = mode.kind === 'channel'
  const personal = mode.kind === 'mine'
  const router = useRouter()
  const space = useSpace()
  const [pane, wide] = useWideEnough(KANBAN_WIDTH)
  const [preferred, setPreferred] = useState<TaskLayout | null>(null)
  const [filters, setFilters] = useState<TaskFilters>({ ...NO_FILTERS, status: personal ? 'open' : 'all' })
  const [expanded, setExpanded] = useState(false)
  const change = (patch: Partial<TaskFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
  }
  const reset = () => {
    setFilters(NO_FILTERS)
  }
  const more = Boolean(page.next)
  const tasks = page.items.filter((task) => belongsTo(task, mode, viewer) && (!filters.scope || task.channel === filters.scope))
  const projects = projectsOf(tasks)
  const visible = tasks.filter((task) => matchesFilters(task, filters, { viewer, today })).toSorted(compareTasks)
  const layout = preferred ?? (!personal && wide && spansLanes(visible) ? 'kanban' : 'list')
  return (
    <div className="scroll-pane @container" ref={pane}>
      <div className="page space-y-5">
        <BoardOverview
          mode={mode}
          tasks={tasks}
          projects={projects}
          partial={more}
          viewer={viewer}
          today={today}
          status={filters.status}
          onChange={(status) => {
            change({ status })
          }}
        />
        <TaskFilterBar
          filters={filters}
          onChange={change}
          onReset={reset}
          expanded={expanded}
          onToggle={() => {
            setExpanded(!expanded)
          }}
          layout={layout}
          onLayout={setPreferred}
          hidden={{ channel: inChannel, person: mode.kind === 'person', project: mode.kind === 'project' }}
          directory={directory}
          actors={actors}
          related={involvedIn(tasks)}
          projects={projects.map(({ name }) => name)}
        />
        {more && <p className="subtle">Sono caricati solo i primi {page.items.length} task: conteggi e filtri non includono gli altri.</p>}
        {page.channelRequired === true && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="subtle">Canale richiesto</p>
            <DirectoryChannelSelect
              directory={directory}
              compact
              className="min-w-40"
              label="Scegli un canale"
              value=""
              onChange={(value) => {
                router.push(channelTasksPath(space, value))
              }}
            />
          </div>
        )}
        {page.channelRequired !== true && visible.length > 0 && (
          <TaskResults layout={layout} tasks={visible} base={base} showChannel={!inChannel} showProject={mode.kind !== 'project'} />
        )}
        {page.channelRequired !== true && !visible.length && (
          <NoTasks
            title={personal ? 'Sei in pari' : 'Nessun task'}
            filteredOut={tasks.length > 0 || more}
            onReset={isFiltering(filters) && tasks.length > 0 ? reset : undefined}
            seed={seedFor(mode, filters, tasks, viewer)}
            directory={directory}
            readOnly={readOnly}
            base={base}
            tasks={inChannel ? page : undefined}
          />
        )}
      </div>
    </div>
  )
}

const COUNTERS = [
  ['mine', 'Assegnati a me'],
  ['agents', 'I miei agenti'],
  ['decision', 'Da decidere'],
  ['overdue', 'In ritardo'],
] as const satisfies readonly (readonly [StatusFilter, string])[]

interface BoardOverviewProps extends PersonalCountersProps {
  mode: TaskBoardMode
  projects: ProjectOverview[]
}

const BoardOverview = ({ mode, projects, ...counters }: BoardOverviewProps) => {
  const { tasks, partial } = counters
  if (mode.kind === 'mine') {
    return <PersonalCounters {...counters} />
  }
  if (mode.kind === 'project' && tasks.length > 0) {
    return <ProjectStatus items={tasks} partial={partial} />
  }
  if (mode.kind === 'all' && projects.length > 0) {
    return <ProjectCards projects={projects} />
  }
  if (mode.kind === 'person' && mode.actor.canWrite === false) {
    return <p className="subtle">Agente in sola lettura</p>
  }
  return null
}

interface PersonalCountersProps {
  tasks: ChatTask[]
  partial: boolean
  viewer: string
  today: string
  status: StatusFilter
  onChange: (status: StatusFilter) => void
}

const PersonalCounters = ({ tasks, partial, viewer, today, status, onChange }: PersonalCountersProps) => (
  <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
    {COUNTERS.map(([key, title]) => (
      <button
        type="button"
        key={key}
        className={cn(
          'hover:bg-muted flex flex-col gap-1 rounded-xl border p-3.5 text-left',
          status === key && 'border-primary/40 bg-accent/70'
        )}
        aria-pressed={status === key}
        onClick={() => {
          onChange(status === key ? 'open' : key)
        }}
      >
        <span className="text-muted-foreground text-[13px]">{title}</span>
        <span className="text-[23px] leading-7 font-semibold tracking-tight tabular-nums">
          {tasks.filter((task) => matchesStatus(task, key, { viewer, today })).length}
          {partial && '+'}
        </span>
      </button>
    ))}
  </div>
)

interface NoTasksProps {
  title: string
  filteredOut: boolean
  onReset?: () => void
  seed: TaskSeed
  directory: Promise<Directory>
  readOnly: boolean
  base: string
  tasks?: TasksPage
}

const NoTasks = ({ title, filteredOut, onReset, readOnly, ...newTask }: NoTasksProps) => {
  const reset = onReset && (
    <button type="button" className="button" onClick={onReset}>
      Azzera filtri
    </button>
  )
  const create = readOnly ? undefined : (
    <NewTaskButton {...newTask} className="button primary">
      <Plus />
      Nuovo task
    </NewTaskButton>
  )
  return (
    <div className="pt-[5vh]">
      <Empty icon={CircleCheckBig} title={filteredOut ? 'Nessun task corrispondente' : title} action={reset ?? create} />
    </div>
  )
}

interface TaskResultsProps {
  tasks: ChatTask[]
  base: string
  showChannel: boolean
  showProject: boolean
}

const TaskResults = ({ layout, ...results }: TaskResultsProps & { layout: TaskLayout }) =>
  layout === 'list' ? <TaskRows {...results} /> : <Kanban {...results} />

const TaskRows = ({ tasks, base, showChannel, showProject }: TaskResultsProps) => (
  <div className={ROW_LIST}>
    {tasks.map((task) => (
      <TaskCard task={task} key={task.id} base={base} row showChannel={showChannel} showProject={showProject} />
    ))}
  </div>
)

const Kanban = ({ tasks, base, showChannel, showProject }: TaskResultsProps) => (
  <div className={KANBAN}>
    {LANES.map(({ id, name, tone }) => {
      const items = tasks.filter((task) => laneFor(task.state).id === id)
      return (
        <section key={id} className={KANBAN_LANE}>
          <h2 className="flex items-center gap-2 px-1.5 py-1 text-sm font-semibold">
            <span className={cn('size-2 rounded-full', tone)} />
            {name}
            <span className="text-muted-foreground ml-auto text-[12px] font-medium tabular-nums">{items.length}</span>
          </h2>
          {items.length ? (
            items.map((task) => <TaskCard key={task.id} task={task} base={base} showChannel={showChannel} showProject={showProject} />)
          ) : (
            <p className="text-muted-foreground rounded-xl border border-dashed py-5 text-center text-xs">Nessun task</p>
          )}
        </section>
      )
    })}
  </div>
)
