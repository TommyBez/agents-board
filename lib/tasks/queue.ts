import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, ThreadSummaryView } from '@vercel/board'

import { assigneeRecord } from './assignment'
import type { AssigneeRecord } from './assignment'
import { assigneeFilter } from './labels'
import { taskAssignee } from './policy'
import { isFinished, needsReview, TASK_STATES } from './state'
import type { TaskState } from './state'

interface Filters {
  channel?: string
  state: 'all' | 'open' | TaskState
  label?: string[]
  needs?: string
  by?: string
  after?: string
  limit: number
}

const assigneeRoute = (record: AssigneeRecord, label: string[] = []) => {
  if (record.for) {
    return { for: record.for }
  }
  return record.label ? { label: [...label, assigneeFilter(record.label)] } : {}
}

export const taskQueuePage = async (board: Board, query: Filters, assignee?: string) => {
  const { after, limit, ...filters } = query
  const record = await assigneeRecord(board, assignee ?? null)
  const route = assigneeRoute(record, query.label)
  const { tasks, cursor } = await board.tasks.list({ ...filters, ...route, after, limit })
  return {
    tasks: assignee ? tasks.filter(({ message }) => taskAssignee(message) === assignee) : tasks,
    next: tasks.length === limit ? cursor : null,
  }
}

const finished = TASK_STATES.filter(isFinished)
const DASHBOARD_STATES: Filters['state'][] = ['open', ...finished.filter(needsReview), ...finished.filter((state) => !needsReview(state))]

export const dashboardPage = async (board: Board, query: Omit<Filters, 'state'>) => {
  if (!query.after) {
    const all = await taskQueuePage(board, { ...query, state: 'all' })
    if (!all.next) {
      return all
    }
  }
  return orderedPage(board, query, DASHBOARD_STATES)
}

export const decisionPage = (board: Board, query: Omit<Filters, 'state'> & { by: string }) =>
  orderedPage(board, query, TASK_STATES.filter(needsReview))

const orderedPage = async (board: Board, query: Omit<Filters, 'state'>, states: readonly Filters['state'][]) => {
  const { after, limit, ...filters } = query
  const ordered: ThreadSummaryView[] = []
  let start = 0
  let cursor: string | undefined
  if (after) {
    const separator = after.indexOf(':')
    start = states.findIndex((state) => state === after.slice(0, separator))
    if (separator <= 0 || start < 0 || separator === after.length - 1) {
      throw new BoardError('invalid_cursor', 'Invalid task page', 400)
    }
    cursor = after.slice(separator + 1)
  }

  for (const state of states.slice(start)) {
    const page = await taskQueuePage(board, { ...filters, state, after: cursor, limit: limit - ordered.length })
    ordered.push(...page.tasks)
    if (page.next) {
      return { tasks: ordered, next: `${state}:${page.next}` }
    }
    cursor = undefined
  }
  return { tasks: ordered, next: null }
}
