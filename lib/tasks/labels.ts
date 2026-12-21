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
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return false
  }
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export const validProject = (value: string) =>
  typeof value === 'string' && value.trim().length <= MAX_PROJECT && ![...value].some((character) => character < ' ' || character === '|')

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

export const fieldLabels = (fields: TaskFields): Record<string, string> => {
  const labels: Record<string, string> = {}
  if (fields.project.trim()) {
    labels.project = fields.project.trim()
  }
  if (fields.priority !== 'normal') {
    labels.priority = fields.priority
  }
  if (fields.due) {
    labels.due = fields.due
  }
  return labels
}

export const fieldCondition = (labels: Record<string, string>): Record<FieldKey, string | null> =>
  Object.fromEntries(FIELD_KEYS.map((key) => [key, labels[key] ?? null])) as Record<FieldKey, string | null>

export const fieldFilter = (fields: { project?: string; priority?: Priority }, extra: string[] = []) => {
  const label = [...extra]
  if (fields.project) {
    label.push(`project=${fields.project}`)
  }
  if (fields.priority && fields.priority !== 'normal') {
    label.push(`priority=${fields.priority}`)
  }
  return {
    label: label.length ? label : undefined,
    matches: (labels: Record<string, string>) => !fields.priority || taskFields(labels).priority === fields.priority,
  }
}

export const assigneeFilter = (handle: string): string => `${ASSIGNEE_LABEL}=${handle}`
