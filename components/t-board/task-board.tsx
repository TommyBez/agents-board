'use client'

import { CircleCheckBig } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { z } from 'zod/mini'

import {
  contextualFilterOptions,
  isFiltering,
  matchesFilters,
  matchesStatus,
  NO_FILTERS,
  NO_PROJECT,
  MY_AGENTS,
  UNASSIGNED,
} from '@/lib/tasks/filters'
import type { TaskFilters } from '@/lib/tasks/filters'
import { compareTasks, concerns, mine, projectsOf } from '@/lib/tasks/overview'
import type { TasksPage } from '@/lib/tasks/queries'
import { LANES, laneFor } from '@/lib/tasks/state'
import type { ChatTask, Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useDates } from './dates'
import { Empty } from './empty'
import { KANBAN, KANBAN_LANE, KANBAN_WIDTH, ROW_LIST } from './row-layout'
import { TaskCard } from './task-card'
import { STATUS_LABELS, TaskFilterBar } from './task-filter-bar'
import type { TaskLayout } from './task-filter-bar'
import { ProjectCards, ProjectStatus } from './task-progress'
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

const spansLanes = (tasks: ChatTask[]) => new Set(tasks.map((task) => laneFor(task.state).id)).size > 1

interface TaskBoardProps {
  mode: TaskBoardMode
  base: string
  tasks: TasksPage
  viewer: string
  directory: Promise<Directory>
}

const boardQuery = (filters: TaskFilters, mode: TaskBoardMode) => {
  const params = new URLSearchParams()
  const local = { ...filters }
  const { status, channel, project, priority, person } = filters
  if (status !== 'all' && status !== 'open' && status !== 'decision') {
    params.set('state', status)
    local.status = 'all'
  }
  if (priority && priority !== 'normal') {
    params.set('priority', priority)
    local.priority = ''
  }
  if (channel) {
    params.set('channel', channel)
    local.channel = ''
  }
  if (project && project !== NO_PROJECT) {
    params.set('project', project)
    local.project = ''
  }
  if (person && person !== MY_AGENTS && person !== UNASSIGNED) {
    params.set('person', person)
    local.person = ''
  }
  if (!params.size) {
    return { query: '', local }
  }
  if (mode.kind === 'channel') {
    params.set('channel', mode.channel)
  }
  if (mode.kind === 'project') {
    params.set('project', mode.project)
  }
  if (mode.kind === 'person') {
    params.set('person', mode.actor.handle)
  }
  return { query: params.toString(), local }
}

const useBoardMatches = (query: string, page: TasksPage) => {
  const space = useSpace()
  const [result, setResult] = useState<{ url: string; page: TasksPage; ids: Set<string> } | null>(null)
  const url = query ? `/api/spazi/${space}/tasks/matches?${query}` : ''
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      if (!url) {
        return
      }
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (!response.ok) {
        return
      }
      const ids = z.array(z.string()).parse(await response.json())
      if (!signal.aborted) {
        setResult({ url, page, ids: new Set(ids) })
      }
    }
    load().catch(() => null)
    return () => {
      controller.abort()
    }
  }, [url, page])
  return result?.url === url && result.page === page ? result.ids : null
}

export const TaskBoard = ({ mode, base, tasks: page, viewer, directory }: TaskBoardProps) => {
  const { today: localDay } = useDates()
  const today = localDay ?? ''
  const inChannel = mode.kind === 'channel'
  const personal = mode.kind === 'mine'
  const allTasksHeadingId = useId()

  const [pane, wide] = useWideEnough(KANBAN_WIDTH)
  const [preferred, setPreferred] = useState<TaskLayout | null>(null)
  const defaults: TaskFilters = { ...NO_FILTERS, status: personal ? 'open' : 'all' }
  const [filters, setFilters] = useState(defaults)
  const emptyTitle = personal ? 'Sei in pari' : 'Nessun task'
  const filtering = isFiltering(filters, defaults.status)
  const [expanded, setExpanded] = useState(false)
  const change = (patch: Partial<TaskFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
  }
  const reset = () => {
    setFilters(defaults)
  }

  const perspective = { viewer, today }
  const tasks = page.items.filter((task) => belongsTo(task, mode, viewer))
  const projects = projectsOf(tasks)
  const hidden = { channel: inChannel, person: mode.kind === 'person', project: mode.kind === 'project' }
  const options = contextualFilterOptions(tasks, filters, { ...perspective, defaultStatus: defaults.status, hidden })
  const withoutStatus = personal ? tasks.filter((task) => matchesFilters(task, { ...filters, status: 'all' }, perspective)) : []
  const statusItems = options.statuses.map((value) => {
    const label = STATUS_LABELS[value]
    if (!personal) {
      return { value, label }
    }
    const count = withoutStatus.filter((task) => matchesStatus(task, value, perspective)).length
    return { value, label: `${label} · ${count}` }
  })
  const { query, local } = boardQuery(filters, mode)
  const ids = useBoardMatches(query, page)
  const visible = tasks
    .filter((task) => (!ids || ids.has(task.id)) && matchesFilters(task, ids ? local : filters, perspective))
    .toSorted(compareTasks)
  const layout = preferred ?? (!personal && wide && spansLanes(visible) ? 'kanban' : 'list')
  const showAllTasksSection = mode.kind === 'all' && tasks.length > 0
  const boardContent = (
    <>
      <TaskFilterBar
        statusItems={statusItems}
        filters={filters}
        options={options}
        viewer={viewer}
        directory={directory}
        onChange={change}
        onReset={filtering ? reset : undefined}
        expanded={expanded}
        onToggle={() => {
          setExpanded((current) => !current)
        }}
        layout={layout}
        onLayout={setPreferred}
      />
      {visible.length > 0 && (
        <TaskResults
          layout={layout}
          tasks={visible}
          base={base}
          showChannel={!inChannel}
          showProject={mode.kind !== 'project'}
          nested={showAllTasksSection}
        />
      )}
      {!visible.length && (
        <div className="pt-[5vh]">
          <Empty icon={CircleCheckBig} title={filtering ? 'Nessun task corrispondente' : emptyTitle} />
        </div>
      )}
    </>
  )
  return (
    <div className="scroll-pane @container" ref={pane}>
      <div className="page space-y-6">
        <BoardOverview mode={mode} tasks={tasks} projects={projects} />
        {showAllTasksSection ? (
          <section aria-labelledby={allTasksHeadingId} className={cn('space-y-4', projects.length > 0 && 'border-t pt-6')}>
            <div className="flex items-baseline gap-2">
              <h2 id={allTasksHeadingId} className="text-[15px] font-semibold tracking-[-.015em]">
                Tutti i task
              </h2>
              <span className="text-muted-foreground text-xs font-medium tabular-nums">
                {filtering ? `${visible.length} di ${tasks.length}` : tasks.length}
              </span>
            </div>
            {boardContent}
          </section>
        ) : (
          <div className="space-y-5">{boardContent}</div>
        )}
      </div>
    </div>
  )
}

interface BoardOverviewProps {
  mode: TaskBoardMode
  tasks: ChatTask[]
  projects: ReturnType<typeof projectsOf>
}

const BoardOverview = ({ mode, tasks, projects }: BoardOverviewProps) => {
  if (mode.kind === 'project' && tasks.length > 0) {
    return <ProjectStatus items={tasks} />
  }
  if (mode.kind === 'all' && projects.length > 0) {
    return <ProjectCards projects={projects} />
  }
  if (mode.kind === 'person' && mode.actor.canWrite === false) {
    return <p className="subtle">Agente in sola lettura</p>
  }
  return null
}

interface TaskResultsProps {
  tasks: ChatTask[]
  base: string
  showChannel: boolean
  showProject: boolean
  nested: boolean
}

const TaskResults = ({ layout, ...results }: TaskResultsProps & { layout: TaskLayout }) =>
  layout === 'list' ? <TaskRows {...results} /> : <Kanban {...results} />

const TaskRows = ({ tasks, base, showChannel, showProject }: Omit<TaskResultsProps, 'nested'>) => (
  <div className={ROW_LIST}>
    {tasks.map((task) => (
      <TaskCard task={task} key={task.id} base={base} row showChannel={showChannel} showProject={showProject} />
    ))}
  </div>
)

const Kanban = ({ tasks, base, showChannel, showProject, nested }: TaskResultsProps) => {
  const Heading = nested ? 'h3' : 'h2'
  return (
    <div className={KANBAN}>
      {LANES.map(({ id, name, tone }) => {
        const items = tasks.filter((task) => laneFor(task.state).id === id)
        return (
          <section key={id} className={KANBAN_LANE}>
            <Heading className="flex items-center gap-2 px-1.5 py-1 text-sm font-semibold">
              <span className={cn('size-2 rounded-full', tone)} />
              {name}
              <span className="text-muted-foreground ml-auto text-[12px] font-medium tabular-nums">{items.length}</span>
            </Heading>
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
}
