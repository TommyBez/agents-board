import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, TasksQueryInput, ThreadSummaryView } from '@vercel/board'

import { team } from '@/lib/board'

import { assigneeRecord } from './assignment'
import { ASSIGNEE_LABEL } from './labels'
import { taskAssignee } from './policy'
import { needsReview, TASK_STATES } from './state'

type State = NonNullable<TasksQueryInput['state']>

interface Query extends Pick<TasksQueryInput, 'channel' | 'needs' | 'by' | 'after'> {
  label?: string[]
  limit: number
}

export const taskQueuePage = async (board: Board, query: Query & { state: State }, assignee?: string) => {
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

export const dashboardPage = async (board: Board, query: Query) => {
  if (query.after === undefined) {
    const all = await taskQueuePage(board, { ...query, state: 'all' })
    if (all.next === null) {
      return all
    }
  }
  return await orderedPage(board, query, ['open', 'failed', 'completed', 'canceled'])
}

export const decisionPage = async (board: Board, query: Query & { by: string }) =>
  await orderedPage(board, query, TASK_STATES.filter(needsReview))

const orderedPage = async (board: Board, query: Query, states: State[]): Promise<{ tasks: ThreadSummaryView[]; next: string | null }> => {
  const { after } = query
  const start = after === undefined ? 0 : states.findIndex((state) => after.startsWith(`${state}:`))
  const cursor = after?.slice(after.indexOf(':') + 1)
  if (start === -1 || cursor === '') {
    throw new BoardError('invalid_cursor', 'Invalid task page', 400)
  }
  const [state, ...later] = states.slice(start)
  const { tasks, next } = await taskQueuePage(board, { ...query, after: cursor, state })
  if (next !== null || !later.length) {
    return { tasks, next: next === null ? null : `${state}:${next}` }
  }
  const following = await orderedPage(board, { ...query, after: undefined, limit: query.limit - tasks.length }, later)
  return { tasks: [...tasks, ...following.tasks], next: following.next }
}
