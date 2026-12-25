import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, TasksQueryInput, ThreadSummaryView } from '@vercel/board'

import { team } from '@/lib/board'

import { assigneeRecord } from './assignment'
import { ASSIGNEE_LABEL } from './labels'
import { taskAssignee } from './policy'
import { needsReview, TASK_STATES } from './state'
import type { TaskState } from './state'

interface Filters extends Pick<TasksQueryInput, 'channel' | 'needs' | 'by' | 'after'> {
  state: 'all' | 'open' | TaskState
  label?: string[]
  limit: number
}

export const taskQueuePage = async (board: Board, query: Filters, assignee?: string) => {
  const record = await assigneeRecord(team, board, assignee ?? null)
  const { tasks, cursor } = await board.tasks.list({
    ...query,
    for: record.for ?? undefined,
    label: record.label === null ? query.label : [...(query.label ?? []), `${ASSIGNEE_LABEL}=${record.label}`],
  })
  return {
    tasks: assignee === undefined ? tasks : tasks.filter(({ message }) => taskAssignee(message) === assignee),
    next: tasks.length === query.limit ? cursor : null,
  }
}

const DASHBOARD_STATES: Filters['state'][] = ['open', 'failed', 'completed', 'canceled']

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
  if (next !== null || !later.length) {
    return { tasks, next: next === null ? null : `${state}:${next}` }
  }
  const following = await statesPage(board, { ...query, after: undefined, limit: query.limit - tasks.length }, later)
  return { tasks: [...tasks, ...following.tasks], next: following.next }
}
