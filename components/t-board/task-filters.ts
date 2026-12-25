import { concerns, needsDecision, overdue } from '@/lib/tasks/overview'
import type { ChatTask } from '@/lib/tasks/queries'
import { isFinished, TASK_STATE } from '@/lib/tasks/state'
import type { TaskState } from '@/lib/tasks/state'

interface Perspective {
  viewer: string
  today: string
}

const inState = <State extends TaskState>(state: State, label: string = TASK_STATE[state].name) => ({
  value: state,
  label,
  matches: (task: ChatTask) => task.state === state,
})

export const STATUS_FILTERS = [
  { value: 'all', label: 'Tutti', matches: () => true },
  { value: 'open', label: 'Aperti', matches: (task) => !isFinished(task.state) || needsDecision(task) },
  { value: 'mine', label: 'Assegnati a me', matches: (task, { viewer }) => concerns(task, viewer) && !isFinished(task.state) },
  {
    value: 'agents',
    label: 'I miei agenti',
    matches: (task, { viewer }) => !isFinished(task.state) && (task.assignee?.via === viewer || task.workingBy?.via === viewer),
  },
  inState('ready'),
  inState('claimed'),
  inState('waiting'),
  inState('blocked', 'Bloccati'),
  { value: 'decision', label: 'Da decidere', matches: needsDecision },
  { value: 'overdue', label: 'In ritardo', matches: (task, { today }) => overdue(task, today) },
  { value: 'urgent', label: 'Urgenti', matches: (task) => task.priority === 'urgent' && !isFinished(task.state) },
  inState('failed', 'Falliti'),
  { value: 'done', label: 'Chiusi', matches: (task) => TASK_STATE[task.state].lane === 'closed' },
] as const satisfies readonly { value: string; label: string; matches: (task: ChatTask, perspective: Perspective) => boolean }[]
export type StatusFilter = (typeof STATUS_FILTERS)[number]['value']

export const UNASSIGNED = '*'

export interface TaskFilters {
  scope: string
  person: string
  project: string
  status: StatusFilter
  query: string
}

export const NO_FILTERS: TaskFilters = { scope: '', person: '', project: '', status: 'all', query: '' }

export const isFiltering = ({ scope, person, project, status, query }: TaskFilters) =>
  Boolean(query || person || project || scope || status !== 'all')

const matchesPerson = (task: ChatTask, person: string) =>
  person === UNASSIGNED ? !task.assignee && !task.workingBy : concerns(task, person)

const matchesQuery = (task: ChatTask, query: string) =>
  [task.text, task.project, task.assignee?.handle, task.workingBy?.handle, task.result, task.blocked?.reason, task.channel].some(
    (value) => value?.toLocaleLowerCase('it').includes(query.trim().toLocaleLowerCase('it')) === true
  )

export const matchesFilters = (task: ChatTask, { person, project, status, query }: TaskFilters, perspective: Perspective) =>
  (!person || matchesPerson(task, person)) &&
  (!project || task.project === project) &&
  STATUS_FILTERS.some(({ value, matches }) => value === status && matches(task, perspective)) &&
  matchesQuery(task, query)
