import 'server-only'
import { BoardError, type Board, type ThreadSummaryView } from '@vercel/board'
import { reservation } from './assignment'
import { assigneeFilter } from './labels'
import { taskAssignee } from './policy'
import { isFinished, needsReview, TASK_STATES, type TaskState } from './state'

type Filters = {
  channel?: string
  state: 'all' | 'open' | TaskState
  label?: string[]
  needs?: string
  by?: string
  after?: string
  limit: number
}

const LEGACY = 'label:'

// Native reservations survive a missing or stale display label. Older workspaces
// also have unreserved, label-only tasks. Consume the two Board cursors in turn.
// Do not compare cursors or derive them from timestamps or message IDs.
export async function taskQueuePage(board: Board, query: Filters, assignee?: string) {
  const { after, limit, ...filters } = query
  const page = async (extra: { for?: string; label?: string[]; after?: string }, size: number) => {
    const { tasks, cursor } = await board.tasks.list({ ...filters, ...extra, limit: size })
    return { tasks, next: tasks.length === size ? cursor : null }
  }
  if (!assignee) return page({ after }, limit)
  const actor = await reservation(board, assignee)
  const legacyCursor = after?.startsWith(LEGACY)
  const reserved = actor && !legacyCursor ? await page({ for: actor, after }, limit) : null
  if (reserved?.next) return reserved
  const rows = reserved?.tasks ?? []
  const legacy = await page(
    {
      label: [...(query.label ?? []), assigneeFilter(assignee)],
      after: actor ? (legacyCursor ? after?.slice(LEGACY.length) : undefined) : after,
    },
    limit - rows.length,
  )
  return {
    tasks: rows.concat(legacy.tasks.filter(({ message }) => (!actor || !message.task?.for) && taskAssignee(message) === assignee)),
    next: actor && legacy.next ? LEGACY + legacy.next : legacy.next,
  }
}

// Board's 'open' covers every unfinished state; then the finished ones that need a decision, then the rest.
const finished = TASK_STATES.filter(isFinished)
const DASHBOARD_STATES: Filters['state'][] = ['open', ...finished.filter(needsReview), ...finished.filter((state) => !needsReview(state))]

// Avoid burying today's work under years of closed tasks. Small boards need
// one read. For larger sets, drain each disjoint native state in order, never
// passing one state's cursor to another. MCP keeps its own oldest-first API.
export async function dashboardPage(board: Board, query: Omit<Filters, 'state'>) {
  if (!query.after) {
    const all = await taskQueuePage(board, { ...query, state: 'all' })
    if (!all.next) return all
  }
  return orderedPage(board, query, DASHBOARD_STATES)
}

export function decisionPage(board: Board, query: Omit<Filters, 'state'> & { by: string }) {
  return orderedPage(board, query, TASK_STATES.filter(needsReview))
}

async function orderedPage(board: Board, query: Omit<Filters, 'state'>, states: readonly Filters['state'][]) {
  const { after, limit, ...filters } = query
  const ordered: ThreadSummaryView[] = []
  let start = 0
  let cursor: string | undefined
  if (after) {
    const separator = after.indexOf(':')
    start = states.findIndex((state) => state === after.slice(0, separator))
    if (separator <= 0 || start < 0 || separator === after.length - 1) throw new BoardError('invalid_cursor', 'Invalid task page', 400)
    cursor = after.slice(separator + 1)
  }

  for (const state of states.slice(start)) {
    const page = await taskQueuePage(board, { ...filters, state, after: cursor, limit: limit - ordered.length })
    ordered.push(...page.tasks)
    if (page.next) return { tasks: ordered, next: state + ':' + page.next }
    cursor = undefined
  }
  return { tasks: ordered, next: null }
}
