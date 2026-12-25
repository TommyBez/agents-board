export const FIELD_KEYS = ['project', 'priority', 'due'] as const
export type FieldKey = (typeof FIELD_KEYS)[number]

export const ASSIGNEE_LABEL = 'assegnato'

export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

export interface TaskFields {
  project: string
  priority: Priority
  due: string
}

export const DEFAULT_FIELDS: TaskFields = { project: '', priority: 'normal', due: '' }
export const MAX_PROJECT = 60

const validDate = (value: string) => {
  const date = new Date(value)
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const BELOW_SPACE = /[^ -\u{10FFFF}]/u

export const validProject = (value: string) =>
  typeof value === 'string' && value.trim().length <= MAX_PROJECT && !BELOW_SPACE.test(value) && !value.includes('|')

const VALID: Record<FieldKey, (value: string) => boolean> = {
  project: (value) => value !== '' && value === value.trim() && validProject(value),
  priority: (value) => PRIORITIES.some((priority) => priority === value),
  due: validDate,
}

export const invalidFieldLabels = (labels: Readonly<Record<string, string | undefined>>): FieldKey[] =>
  FIELD_KEYS.filter((key) => labels[key] !== undefined && !VALID[key](labels[key]))

export const validFields = (fields: TaskFields) =>
  validProject(fields.project) && PRIORITIES.includes(fields.priority) && invalidFieldLabels(fieldLabels(fields)).length === 0

export const taskFields = (labels: Record<string, string>): TaskFields => ({
  project: labels.project?.trim() ?? '',
  priority: PRIORITIES.find((value) => value === labels.priority) ?? 'normal',
  due: validDate(labels.due) ? labels.due : '',
})

export const fieldLabels = ({ project, priority, due }: TaskFields): Record<string, string> => ({
  ...(project.trim() && { project: project.trim() }),
  ...(priority !== 'normal' && { priority }),
  ...(due && { due }),
})

export const currentLabels = (labels: Record<string, string>, keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, labels[key] ?? null]))

export const fieldFilter = ({ project = '', priority }: { project?: string; priority?: Priority }, extra: string[] = []) => {
  const label = [
    ...extra,
    ...(project ? [`project=${project}`] : []),
    ...(priority && priority !== 'normal' ? [`priority=${priority}`] : []),
  ]
  return {
    label: label.length ? label : undefined,
    matches: (labels: Record<string, string>) => !priority || taskFields(labels).priority === priority,
  }
}

export const assigneeFilter = (handle: string): string => `${ASSIGNEE_LABEL}=${handle}`
