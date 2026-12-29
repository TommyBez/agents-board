import type { MessageRow, Overview, TaskRow } from './overview'

export const TRIAGE_TABS = ['waiting', 'assigned', 'unread', 'follow', 'completed'] as const
export type TriageTab = (typeof TRIAGE_TABS)[number]

export interface DeduplicatedOverview {
  waiting: TaskRow[]
  assigned: TaskRow[]
  unread: MessageRow[]
  follow: TaskRow[]
  completed: TaskRow[]
  mergedThreads: ReadonlySet<string>
  mergedCount: number
}

export const triageOverview = (data: Overview, space: string | null, dismissed: ReadonlyMap<string, number>): DeduplicatedOverview => {
  const inSpace = <T extends { space: { path: string } }>(rows: T[]) =>
    space === null ? rows : rows.filter((row) => row.space.path === space)

  const waiting = inSpace(data.waiting)
  const assigned = inSpace(data.assigned)
  const follow = inSpace(data.follow)
  const completed = inSpace(data.completed)
  const unreadInSpace = inSpace(data.unread.rows).filter((row) => dismissed.get(row.id) !== row.version)

  const taskIds = new Set<string>()
  for (const row of waiting) {
    taskIds.add(row.task.id)
  }
  for (const row of assigned) {
    taskIds.add(row.task.id)
  }

  const mergedThreads = new Set<string>()
  const unread: MessageRow[] = []
  for (const row of unreadInSpace) {
    if (taskIds.has(row.thread)) {
      mergedThreads.add(row.thread)
    } else {
      unread.push(row)
    }
  }

  return {
    waiting,
    assigned,
    unread,
    follow,
    completed,
    mergedThreads,
    mergedCount: unreadInSpace.length - unread.length,
  }
}

export const defaultTriageTab = (view: DeduplicatedOverview): TriageTab => TRIAGE_TABS.find((tab) => view[tab].length > 0) ?? 'waiting'
