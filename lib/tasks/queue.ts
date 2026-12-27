import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, ThreadSummaryView } from '@vercel/board'

import { team } from '@/lib/board'

import { assigneeRecord } from './assignment'
import type { AssigneeRecord } from './assignment'
import { assigneeFilter } from './labels'
import { taskAssignee } from './permissions'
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
  if (record.for !== null) {
    return { for: record.for }
  }
  return record.label === null ? {} : { label: [...label, assigneeFilter(record.label)] }
}

export const taskQueuePage = async (board: Board, query: Filters, assignee?: string) => {
  const { after, limit, ...filters } = query
  const record = await assigneeRecord(team, board, assignee ?? null)
  const route = assigneeRoute(record, query.label)
  const { tasks, cursor } = await board.tasks.list({ ...filters, ...route, after, limit })
  return {
    tasks: assignee === undefined ? tasks : tasks.filter(({ message }) => taskAssignee(message) === assignee),
    next: tasks.length === limit ? cursor : null,
  }
}

const finished = TASK_STATES.filter(isFinished)
const DASHBOARD_STATES: Filters['state'][] = ['open', ...finished.filter(needsReview), ...finished.filter((state) => !needsReview(state))]

export const dashboardPage = async (board: Board, query: Omit<Filters, 'state'>) => {
  if (query.after === undefined) {
    const all = await taskQueuePage(board, { ...query, state: 'all' })
    if (all.next === null) {
      return all
    }
  }
  return await orderedPage(board, query, DASHBOARD_STATES)
}

export const decisionPage = async (board: Board, query: Omit<Filters, 'state'> & { by: string }) =>
  await orderedPage(board, query, TASK_STATES.filter(needsReview))

const orderedPage = async (board: Board, query: Omit<Filters, 'state'>, states: readonly Filters['state'][]) => {
  const { after } = query
  if (after === undefined) {
    return await statesPage(board, query, states)
  }
  const start = states.findIndex((state) => after.startsWith(`${state}:`))
  const cursor = after.slice(after.indexOf(':') + 1)
  if (start === -1 || !cursor) {
    throw new BoardError('invalid_cursor', 'Invalid task page', 400)
  }
  return await statesPage(board, { ...query, after: cursor }, states.slice(start))
}

const statesPage = async (
  board: Board,
  query: Omit<Filters, 'state'>,
  [state, ...later]: readonly Filters['state'][]
): Promise<{ tasks: ThreadSummaryView[]; next: string | null }> => {
  const { tasks, next } = await taskQueuePage(board, { ...query, state })
  if (next !== null) {
    return { tasks, next: `${state}:${next}` }
  }
  if (!later.length) {
    return { tasks, next: null }
  }
  const following = await statesPage(board, { ...query, after: undefined, limit: query.limit - tasks.length }, later)
  return { tasks: [...tasks, ...following.tasks], next: following.next }
}
