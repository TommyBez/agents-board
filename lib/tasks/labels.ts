// The planning fields live in plain Board labels, so unmodified MCP clients can read and filter them.

export const FIELD_KEYS = ['project', 'priority', 'due'] as const
export type FieldKey = (typeof FIELD_KEYS)[number]

/** The display mirror of a task's assignee. A native reservation wins when they disagree. */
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

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validProject(value: string) {
  return typeof value === 'string' && value.trim().length <= MAX_PROJECT && !/[|\u0000-\u001f]/.test(value)
}

const VALID: Record<FieldKey, (value: string) => boolean> = {
  project: (value) => value !== '' && value === value.trim() && validProject(value),
  priority: (value) => PRIORITIES.some((priority) => priority === value),
  due: validDate,
}

export function invalidFieldLabels(labels: Readonly<Record<string, string | undefined>>): FieldKey[] {
  return FIELD_KEYS.filter((key) => labels[key] !== undefined && !VALID[key](labels[key]))
}

export function validFields(fields: TaskFields) {
  return validProject(fields.project) && PRIORITIES.includes(fields.priority) && invalidFieldLabels(fieldLabels(fields)).length === 0
}

export function taskFields(labels: Record<string, string>): TaskFields {
  return {
    project: labels.project?.trim() ?? '',
    priority: PRIORITIES.find((value) => value === labels.priority) ?? 'normal',
    due: validDate(labels.due) ? labels.due : '',
  }
}

/** The labels that store these fields. The defaults are stored as no label. */
export function fieldLabels(fields: TaskFields): Record<string, string> {
  const labels: Record<string, string> = {}
  if (fields.project.trim()) labels.project = fields.project.trim()
  if (fields.priority !== 'normal') labels.priority = fields.priority
  if (fields.due) labels.due = fields.due
  return labels
}

/** The current planning labels as a Board `if` condition: null where none is set. */
export function fieldCondition(labels: Record<string, string>): Record<FieldKey, string | null> {
  return Object.fromEntries(FIELD_KEYS.map((key) => [key, labels[key] ?? null])) as Record<FieldKey, string | null>
}

/**
 * Board label filters for a task query, after any `extra` ones. `priority: 'normal'` is stored as no
 * label, so Board cannot filter it: `matches` checks the priority again on the rows.
 */
export function fieldFilter(fields: { project?: string; priority?: Priority }, extra: string[] = []) {
  const label = [...extra]
  if (fields.project) label.push(`project=${fields.project}`)
  if (fields.priority && fields.priority !== 'normal') label.push(`priority=${fields.priority}`)
  return {
    label: label.length ? label : undefined,
    matches: (labels: Record<string, string>) => !fields.priority || taskFields(labels).priority === fields.priority,
  }
}

export function assigneeFilter(handle: string): string {
  return `${ASSIGNEE_LABEL}=${handle}`
}
