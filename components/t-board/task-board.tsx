'use client'

import { CircleCheckBig, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { channelTasksPath } from '@/lib/channels/routes'
import { compareTasks, concerns, mine, projectsOf } from '@/lib/tasks/overview'
import type { TasksPage } from '@/lib/tasks/queries'
import { LANES, laneFor } from '@/lib/tasks/state'
import type { ChatTask, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { ChannelSelect } from './channel-select'
import { useDates } from './dates'
import { Empty } from './empty'
import { ROW_LIST } from './row-layout'
import { TaskCard } from './task-card'
import type { TaskCardProps } from './task-card'
import { NewTaskButton } from './task-composer'
import type { TaskSeed } from './task-composer'
import { TaskFilterBar } from './task-filter-bar'
import type { TaskLayout } from './task-filter-bar'
import { isFiltering, matchesFilters, NO_FILTERS, STATUS_FILTERS } from './task-filters'
import type { StatusFilter, TaskFilters } from './task-filters'
import { ProjectCards, ProjectStatus } from './task-progress'
import type { ProjectOverview } from './task-progress'
import { useViewer } from './workspace-data'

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
  channel: scope || tasks[0]?.channel,
  project: mode.kind === 'project' ? mode.project : project || undefined,
  assignee: seedAssignee(mode, viewer),
})

const spansLanes = (tasks: ChatTask[]) => new Set(tasks.map((task) => laneFor(task.state).id)).size > 1

const usePerspective = () => ({ viewer: useViewer().handle, today: useDates().today ?? '' })

const KANBAN_WIDTH = 896

const useKanbanFits = () => {
  const [fits, setFits] = useState(false)
  const pane = useCallback((element: HTMLDivElement) => {
    const measure = () => {
      setFits(element.offsetWidth >= KANBAN_WIDTH)
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])
  return [pane, fits] as const
}

interface TaskBoardProps {
  mode: TaskBoardMode
  tasks: TasksPage
}

export const TaskBoard = ({ mode, tasks: page }: TaskBoardProps) => {
  const perspective = usePerspective()
  const { viewer } = perspective
  const inChannel = mode.kind === 'channel'
  const personal = mode.kind === 'mine'
  const router = useRouter()
  const [pane, fits] = useKanbanFits()
  const [preferred, setPreferred] = useState<TaskLayout | null>(null)
  const [filters, setFilters] = useState<TaskFilters>({ ...NO_FILTERS, status: personal ? 'open' : 'all' })
  const change = (patch: Partial<TaskFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
  }
  const reset = () => {
    setFilters(NO_FILTERS)
  }
  const more = Boolean(page.next)
  const tasks = page.items.filter((task) => belongsTo(task, mode, viewer) && (!filters.scope || task.channel === filters.scope))
  const projects = projectsOf(tasks)
  const visible = tasks.filter((task) => matchesFilters(task, filters, perspective)).toSorted(compareTasks)
  const layout = preferred ?? (!personal && fits && spansLanes(visible) ? 'kanban' : 'list')
  const Results = layout === 'list' ? TaskRows : Kanban
  const nothing = personal ? 'Sei in pari' : 'Nessun task'
  return (
    <div className="scroll-pane @container" ref={pane}>
      <div className="page space-y-5">
        <BoardOverview
          mode={mode}
          tasks={tasks}
          projects={projects}
          partial={more}
          status={filters.status}
          onChange={(status) => {
            change({ status })
          }}
        />
        <TaskFilterBar
          kind={mode.kind}
          tasks={tasks}
          projects={projects}
          filters={filters}
          onChange={change}
          onReset={reset}
          layout={layout}
          onLayout={setPreferred}
        />
        {more && <p className="subtle">Sono caricati solo i primi {page.items.length} task: conteggi e filtri non includono gli altri.</p>}
        {page.channelRequired === true && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="subtle">Canale richiesto</p>
            <ChannelSelect
              compact
              className="min-w-40"
              label="Scegli un canale"
              value=""
              onChange={(value) => {
                router.push(channelTasksPath(value))
              }}
            />
          </div>
        )}
        {visible.length > 0 && <Results tasks={visible} showChannel={!inChannel} showProject={mode.kind !== 'project'} />}
        {page.channelRequired !== true && !visible.length && (
          <div className="pt-[5vh]">
            <Empty
              icon={CircleCheckBig}
              title={tasks.length > 0 || more ? 'Nessun task corrispondente' : nothing}
              action={
                isFiltering(filters) && tasks.length > 0 ? (
                  <Button label="Azzera filtri" onClick={reset} />
                ) : (
                  <NewTaskButton
                    seed={seedFor(mode, filters, tasks, viewer)}
                    tasks={inChannel ? page : undefined}
                    className="button primary"
                  >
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
  status: StatusFilter
  onChange: (status: StatusFilter) => void
}

const COUNTED = new Set<StatusFilter>(['mine', 'agents', 'decision', 'overdue'])

const PersonalCounters = ({ tasks, partial, status, onChange }: PersonalCountersProps) => {
  const perspective = usePerspective()
  return (
    <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
      {STATUS_FILTERS.filter(({ value }) => COUNTED.has(value)).map(({ value, label, matches }) => (
        <button
          type="button"
          key={value}
          className={cn(
            'hover:bg-muted flex flex-col gap-1 rounded-xl border p-3.5 text-left',
            status === value && 'border-primary/40 bg-accent/70'
          )}
          aria-pressed={status === value}
          onClick={() => {
            onChange(status === value ? 'open' : value)
          }}
        >
          <span className="text-muted-foreground text-[13px]">{label}</span>
          <span className="text-[23px] leading-7 font-semibold tracking-tight tabular-nums">
            {tasks.filter((task) => matches(task, perspective)).length}
            {partial && '+'}
          </span>
        </button>
      ))}
    </div>
  )
}

interface ResultsProps extends Omit<TaskCardProps, 'task'> {
  tasks: ChatTask[]
}

const TaskRows = ({ tasks, ...shown }: ResultsProps) => (
  <div className={ROW_LIST}>
    {tasks.map((task) => (
      <TaskCard key={task.id} task={task} row {...shown} />
    ))}
  </div>
)

const Kanban = ({ tasks, ...shown }: ResultsProps) => (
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
            <span className="text-muted-foreground ml-auto text-[12px] font-medium tabular-nums">{items.length}</span>
          </h2>
          {items.length ? (
            items.map((task) => <TaskCard key={task.id} task={task} {...shown} />)
          ) : (
            <p className="text-muted-foreground rounded-xl border border-dashed py-5 text-center text-xs">Nessun task</p>
          )}
        </section>
      )
    })}
  </div>
)
