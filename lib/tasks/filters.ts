import type { ChatAuthor, ChatTask } from '../types'
import { PRIORITIES } from './labels'
import type { Priority } from './labels'
import { concerns, needsDecision, overdue } from './overview'
import { isFinished, laneFor } from './state'
import type { TaskState } from './state'

export const STATUS_VALUES = ['all', 'open', 'ready', 'claimed', 'waiting', 'blocked', 'decision', 'failed', 'done'] as const
export type StatusFilter = (typeof STATUS_VALUES)[number]

export const DUE_VALUES = ['overdue', 'today', 'week', 'scheduled', 'none'] as const
export type DueFilter = '' | (typeof DUE_VALUES)[number]
export type ActiveDueFilter = Exclude<DueFilter, ''>

export type PriorityFilter = '' | Priority

export const UNASSIGNED = '*'
export const MY_AGENTS = '*agents'
export const NO_PROJECT = '|none'

export interface FilterPerspective {
  viewer: string
  today: string
}

export interface TaskFilters {
  status: StatusFilter
  person: string
  priority: PriorityFilter
  due: DueFilter
  channel: string
  project: string
  query: string
}

export const NO_FILTERS: TaskFilters = {
  status: 'all',
  person: '',
  priority: '',
  due: '',
  channel: '',
  project: '',
  query: '',
}

export const SECONDARY_FILTER_KEYS = ['person', 'priority', 'due', 'channel', 'project'] as const
export type SecondaryFilterKey = (typeof SECONDARY_FILTER_KEYS)[number]

export interface FilterHidden {
  channel: boolean
  person: boolean
  project: boolean
}

export interface ContextualFilterOptions {
  statuses: StatusFilter[]
  people: {
    me: ChatAuthor | null
    hasMe: boolean
    hasMyAgents: boolean
    hasUnassigned: boolean
    others: ChatAuthor[]
    visible: boolean
  }
  priorities: Priority[]
  showPriority: boolean
  dues: ActiveDueFilter[]
  showDue: boolean
  channels: string[]
  showChannel: boolean
  projects: {
    names: string[]
    hasNone: boolean
    visible: boolean
  }
  hasMore: boolean
}

type StatusRule = (task: ChatTask, perspective: FilterPerspective) => boolean

const inState =
  (state: TaskState): StatusRule =>
  (task) =>
    task.state === state

const STATUS_RULES: Record<StatusFilter, StatusRule> = {
  all: () => true,
  open: (task) => !isFinished(task.state) || needsDecision(task),
  ready: inState('ready'),
  claimed: inState('claimed'),
  waiting: inState('waiting'),
  blocked: inState('blocked'),
  decision: needsDecision,
  failed: inState('failed'),
  done: (task) => laneFor(task.state).id === 'closed',
}

const SPECIFIC_STATUSES = [
  'ready',
  'claimed',
  'waiting',
  'blocked',
  'decision',
  'failed',
  'done',
] as const satisfies readonly StatusFilter[]

export const matchesStatus = (task: ChatTask, status: StatusFilter, perspective: FilterPerspective) =>
  STATUS_RULES[status](task, perspective)

export const isUnassigned = (task: ChatTask) => !task.assignee && !task.workingBy

export const concernsMyAgents = (task: ChatTask, viewer: string) =>
  Boolean(viewer) && (task.assignee?.via === viewer || task.workingBy?.via === viewer)

export const matchesPerson = (task: ChatTask, person: string, viewer: string) => {
  if (!person) {
    return true
  }
  if (person === UNASSIGNED) {
    return isUnassigned(task)
  }
  if (person === MY_AGENTS) {
    return concernsMyAgents(task, viewer)
  }
  return concerns(task, person)
}

export const matchesPriority = (task: ChatTask, priority: PriorityFilter) => !priority || task.priority === priority

const shiftDay = (day: string, offset: number) => {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10)
}

export const matchesDue = (task: ChatTask, due: DueFilter, today: string) => {
  if (!due) {
    return true
  }
  if (due === 'overdue') {
    return overdue(task, today)
  }
  if (due === 'today') {
    return Boolean(today && task.due === today)
  }
  if (due === 'week') {
    return Boolean(today && task.due && task.due >= today && task.due <= shiftDay(today, 7))
  }
  if (due === 'scheduled') {
    return Boolean(task.due)
  }
  return !task.due
}

export const matchesChannel = (task: ChatTask, channel: string) => !channel || task.channel === channel

export const matchesProject = (task: ChatTask, project: string) => {
  if (!project) {
    return true
  }
  return project === NO_PROJECT ? !task.project : task.project === project
}

const matchesQuery = (task: ChatTask, query: string) => {
  const needle = query.trim().toLocaleLowerCase('en-GB')
  if (!needle) {
    return true
  }
  return [
    task.text,
    task.expected?.text,
    task.project,
    task.assignee?.handle,
    task.assignee?.name,
    task.workingBy?.handle,
    task.workingBy?.name,
    task.result,
    task.blocked?.reason,
    task.channel,
  ].some((value) => value?.toLocaleLowerCase('en-GB').includes(needle) === true)
}

export const matchesFilters = (task: ChatTask, filters: TaskFilters, perspective: FilterPerspective) =>
  matchesChannel(task, filters.channel) &&
  matchesPerson(task, filters.person, perspective.viewer) &&
  matchesPriority(task, filters.priority) &&
  matchesDue(task, filters.due, perspective.today) &&
  matchesProject(task, filters.project) &&
  matchesStatus(task, filters.status, perspective) &&
  matchesQuery(task, filters.query)

export const activeSecondaryFilters = (filters: TaskFilters): SecondaryFilterKey[] =>
  SECONDARY_FILTER_KEYS.filter((key) => filters[key] !== '')

export const isFiltering = (filters: TaskFilters, defaultStatus: StatusFilter) =>
  Boolean(filters.query || filters.status !== defaultStatus || activeSecondaryFilters(filters).length > 0)

export const involvedPeople = (tasks: readonly ChatTask[]): Map<string, ChatAuthor> => {
  const people = new Map<string, ChatAuthor>()
  for (const task of tasks) {
    for (const actor of [task.assignee, task.workingBy]) {
      if (actor && !people.has(actor.handle)) {
        people.set(actor.handle, actor)
      }
    }
  }
  return people
}

const byName = (a: ChatAuthor, b: ChatAuthor) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })

const countMatching = (tasks: readonly ChatTask[], predicate: (task: ChatTask) => boolean) => tasks.filter(predicate).length

const narrows = (count: number, total: number) => count > 0 && count < total

const statusOptions = (
  tasks: readonly ChatTask[],
  active: StatusFilter,
  defaultStatus: StatusFilter,
  perspective: FilterPerspective
): StatusFilter[] => {
  const openCount = countMatching(tasks, (task) => matchesStatus(task, 'open', perspective))
  const includeOpen = defaultStatus === 'open' || active === 'open' || narrows(openCount, tasks.length)
  return [
    'all',
    ...(includeOpen ? (['open'] as const) : []),
    ...SPECIFIC_STATUSES.filter((status) => active === status || tasks.some((task) => matchesStatus(task, status, perspective))),
  ]
}

const personOptions = (tasks: readonly ChatTask[], active: string, viewer: string, hidden: boolean): ContextualFilterOptions['people'] => {
  const total = tasks.length
  const involved = involvedPeople(tasks)
  const meCount = viewer ? countMatching(tasks, (task) => concerns(task, viewer)) : 0
  const myAgentsCount = countMatching(tasks, (task) => concernsMyAgents(task, viewer))
  const unassignedCount = countMatching(tasks, isUnassigned)
  const others = [...involved.values()].filter((actor) => actor.handle !== viewer).toSorted(byName)
  const otherNarrows = others.some((actor) =>
    narrows(
      countMatching(tasks, (task) => concerns(task, actor.handle)),
      total
    )
  )
  return {
    me: viewer ? (involved.get(viewer) ?? null) : null,
    hasMe: Boolean(viewer) && (active === viewer || narrows(meCount, total)),
    hasMyAgents: Boolean(viewer) && (active === MY_AGENTS || narrows(myAgentsCount, total)),
    hasUnassigned: active === UNASSIGNED || narrows(unassignedCount, total),
    others,
    visible:
      !hidden &&
      (active !== '' || narrows(meCount, total) || narrows(myAgentsCount, total) || narrows(unassignedCount, total) || otherNarrows),
  }
}

const channelOptions = (tasks: readonly ChatTask[], active: string, hidden: boolean) => {
  const channelSet = new Set(tasks.map((task) => task.channel))
  if (active) {
    channelSet.add(active)
  }
  const channels = [...channelSet].toSorted((a, b) => a.localeCompare(b, 'en-GB'))
  return { channels, showChannel: !hidden && (active !== '' || channels.length > 1) }
}

const projectOptions = (tasks: readonly ChatTask[], active: string, hidden: boolean): ContextualFilterOptions['projects'] => {
  const projectSet = new Set(tasks.map((task) => task.project).filter(Boolean))
  if (active && active !== NO_PROJECT) {
    projectSet.add(active)
  }
  const names = [...projectSet].toSorted((a, b) => a.localeCompare(b, 'en-GB'))
  const hasNone =
    active === NO_PROJECT ||
    narrows(
      countMatching(tasks, (task) => !task.project),
      tasks.length
    )
  return {
    names,
    hasNone,
    visible: !hidden && (active !== '' || names.length > 1 || (names.length === 1 && hasNone)),
  }
}

export const contextualFilterOptions = (
  tasks: readonly ChatTask[],
  filters: TaskFilters,
  {
    viewer,
    today,
    defaultStatus,
    hidden,
  }: FilterPerspective & {
    defaultStatus: StatusFilter
    hidden: FilterHidden
  }
): ContextualFilterOptions => {
  const people = personOptions(tasks, filters.person, viewer, hidden.person)
  const priorities = PRIORITIES.filter((priority) => filters.priority === priority || tasks.some((task) => task.priority === priority))
  const showPriority = filters.priority !== '' || priorities.length > 1
  const dues = DUE_VALUES.filter(
    (due) =>
      filters.due === due ||
      narrows(
        countMatching(tasks, (task) => matchesDue(task, due, today)),
        tasks.length
      )
  )
  const showDue = filters.due !== '' || dues.length > 0
  const { channels, showChannel } = channelOptions(tasks, filters.channel, hidden.channel)
  const projects = projectOptions(tasks, filters.project, hidden.project)

  return {
    statuses: statusOptions(tasks, filters.status, defaultStatus, { viewer, today }),
    people,
    priorities,
    showPriority,
    dues,
    showDue,
    channels,
    showChannel,
    projects,
    hasMore: people.visible || showPriority || showDue || showChannel || projects.visible,
  }
}
