export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]
export const PRIORITY_NAMES: Record<Priority, string> = { urgent: 'Urgente', high: 'Alta', normal: 'Normale', low: 'Bassa' }

export interface TaskFields {
  project: string
  priority: Priority
  due: string
}

export const DEFAULT_FIELDS: TaskFields = { project: '', priority: 'normal', due: '' }
export const MAX_PROJECT = 60
export const MAX_PLAN = 15
export const MAX_NEEDS = 20

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validProject(value: string) {
  return typeof value === 'string' && value.trim().length <= MAX_PROJECT && !/[|\u0000-\u001f]/.test(value)
}

export function validFields(fields: TaskFields) {
  return validProject(fields.project) && PRIORITIES.includes(fields.priority) && (fields.due === '' || validDate(fields.due))
}

// Board labels are also readable and filterable by unmodified MCP clients.
export function taskFields(labels: Record<string, string>): TaskFields {
  return {
    project: labels.project?.trim() ?? '',
    priority: PRIORITIES.find((value) => value === labels.priority) ?? 'normal',
    due: validDate(labels.due) ? labels.due : '',
  }
}

export function fieldLabels(fields: TaskFields): Record<string, string> {
  const labels: Record<string, string> = {}
  if (fields.project.trim()) labels.project = fields.project.trim()
  if (fields.priority !== 'normal') labels.priority = fields.priority
  if (fields.due) labels.due = fields.due
  return labels
}

export function localDate(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export interface PlanStep extends TaskFields {
  key: string
  text: string
  assignee: string | null
  needs: string[]
}

// Cutting a step out of a chain must not release downstream work early.
export function withoutStep(steps: PlanStep[], removed: PlanStep) {
  return steps
    .filter((step) => step.key !== removed.key)
    .map((step) => {
      if (!step.needs.includes(removed.key)) return step
      const needs = step.needs.flatMap((id) => (id === removed.key ? removed.needs : [id]))
      return { ...step, needs: [...new Set(needs)] }
    })
}
