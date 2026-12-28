import { concerns, needsDecision, overdue } from '@/lib/tasks/overview'
import { isFinished, laneFor, TASK_STATE } from '@/lib/tasks/state'
import type { TaskState } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'

const byState = <S extends TaskState>(state: S) => [state, TASK_STATE[state].plural] as const

export const STATUS_FILTERS = [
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
export type StatusFilter = (typeof STATUS_FILTERS)[number][0]

interface Perspective {
  viewer: string
  today: string
}

type StatusRule = (task: ChatTask, perspective: Perspective) => boolean

const inState =
  (state: TaskState): StatusRule =>
  (task) =>
    task.state === state

const STATUS_RULES: Record<StatusFilter, StatusRule> = {
  all: () => true,
  open: (task) => !isFinished(task.state) || needsDecision(task),
  mine: (task, { viewer }) => concerns(task, viewer) && !isFinished(task.state),
  agents: (task, { viewer }) => !isFinished(task.state) && (task.assignee?.via === viewer || task.workingBy?.via === viewer),
  ready: inState('ready'),
  claimed: inState('claimed'),
  waiting: inState('waiting'),
  blocked: inState('blocked'),
  decision: needsDecision,
  overdue: (task, { today }) => overdue(task, today),
  urgent: (task) => task.priority === 'urgent' && !isFinished(task.state),
  failed: inState('failed'),
  done: (task) => laneFor(task.state).id === 'closed',
}

export const matchesStatus = (task: ChatTask, status: StatusFilter, perspective: Perspective) => STATUS_RULES[status](task, perspective)

export const UNASSIGNED = '*'

export interface TaskFilters {
  scope: string
  person: string
  project: string
  status: StatusFilter
  query: string
}

export const NO_FILTERS: TaskFilters = { scope: '', person: '', project: '', status: 'all', query: '' }

export const isFiltering = ({ scope, person, project, status, query }: TaskFilters, defaultStatus: StatusFilter) =>
  Boolean(query || person || project || scope || status !== defaultStatus)

const matchesPerson = (task: ChatTask, person: string) =>
  person === UNASSIGNED ? !task.assignee && !task.workingBy : concerns(task, person)

const matchesQuery = (task: ChatTask, query: string) =>
  [
    task.text,
    task.expected?.text,
    task.project,
    task.assignee?.handle,
    task.workingBy?.handle,
    task.result,
    task.blocked?.reason,
    task.channel,
  ].some((value) => value?.toLocaleLowerCase('it').includes(query.trim().toLocaleLowerCase('it')) === true)

export const matchesFilters = (task: ChatTask, { person, project, status, query }: TaskFilters, perspective: Perspective) =>
  (!person || matchesPerson(task, person)) &&
  (!project || task.project === project) &&
  matchesStatus(task, status, perspective) &&
  matchesQuery(task, query)
