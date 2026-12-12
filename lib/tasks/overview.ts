import type { ChatTask } from '@/lib/types'
import { PRIORITIES } from './fields'
import { isFinished, type TaskState } from './policy'

export const LANES = [
  { id: 'todo', name: 'Da fare', states: ['ready'] },
  { id: 'doing', name: 'In corso', states: ['claimed'] },
  { id: 'hold', name: 'In attesa', states: ['blocked', 'waiting', 'failed'] },
  { id: 'closed', name: 'Chiusi', states: ['completed', 'canceled'] },
] as const satisfies readonly { id: string; name: string; states: TaskState[] }[]

export function laneFor(state: TaskState) {
  return LANES.find((lane) => lane.states.some((value) => value === state))!
}

export function concerns(task: ChatTask, actor: string) {
  return task.assignee?.handle === actor || task.workingBy?.handle === actor
}

export function needsDecision(task: ChatTask) {
  return task.viewerCanDecide && (task.state === 'blocked' || task.state === 'failed')
}

export function mine(task: ChatTask, viewer: string) {
  return (
    concerns(task, viewer) ||
    task.viewerIsCreator ||
    needsDecision(task) ||
    task.creator.via === viewer ||
    task.assignee?.via === viewer ||
    task.workingBy?.via === viewer
  )
}

export function overdue(task: ChatTask, today: string) {
  return Boolean(!isFinished(task.state) && task.due && task.due < today)
}

export function compareTasks(a: ChatTask, b: ChatTask) {
  return (
    Number(needsDecision(b)) - Number(needsDecision(a)) ||
    Number(laneFor(a.state).id === 'closed') - Number(laneFor(b.state).id === 'closed') ||
    PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
    (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31') ||
    a.createdAt.localeCompare(b.createdAt)
  )
}

export function progressOf(items: { state: TaskState }[]) {
  const total = items.filter((task) => task.state !== 'canceled').length
  const done = items.filter((task) => task.state === 'completed').length
  const blocked = items.filter((task) => task.state === 'blocked' || task.state === 'failed').length
  return { total, done, blocked, progress: total ? Math.round((done / total) * 100) : 0 }
}

type ProjectTask = Pick<ChatTask, 'project' | 'channel' | 'state' | 'priority' | 'due' | 'id'>

export function projectsOf(tasks: ProjectTask[]) {
  const groups = new Map<string, ProjectTask[]>()
  for (const task of tasks) {
    if (!task.project) continue
    const list = groups.get(task.project) ?? []
    list.push(task)
    groups.set(task.project, list)
  }
  return Array.from(groups, ([name, items]) => {
    const active = items.filter((task) => !isFinished(task.state))
    const nextDue =
      active
        .map(({ due }) => due)
        .filter(Boolean)
        .sort()[0] ?? null
    return {
      name,
      ...progressOf(items),
      channels: [...new Set(items.map(({ channel }) => channel))].sort(),
      nextDue,
      urgent: active.filter((task) => task.priority === 'urgent').length,
      inProgress: active.filter((task) => task.state === 'claimed').length,
      waiting: active.filter((task) => task.state === 'waiting').length,
      readyIds: active.filter((task) => task.state === 'ready').map(({ id }) => id),
      reviewIds: items.filter((task) => task.state === 'failed' || task.state === 'blocked').map(({ id }) => id),
    }
  }).sort(
    (a, b) =>
      b.blocked - a.blocked ||
      b.urgent - a.urgent ||
      (a.nextDue ?? '9999-12-31').localeCompare(b.nextDue ?? '9999-12-31') ||
      a.progress - b.progress ||
      a.name.localeCompare(b.name, 'it'),
  )
}
