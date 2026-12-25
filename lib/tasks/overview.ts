import { PRIORITIES } from './labels'
import type { ChatTask } from './queries'
import { isFinished, needsReview, TASK_STATE } from './state'
import type { TaskState } from './state'

const NO_DATE = '9999-12-31'

export const concerns = (task: ChatTask, actor: string) => task.assignee?.handle === actor || task.workingBy?.handle === actor

export const needsDecision = (task: ChatTask) => task.can.owner && needsReview(task.state)

export const mine = (task: ChatTask, viewer: string) =>
  needsDecision(task) || [task.creator, task.assignee, task.workingBy].some((actor) => actor?.handle === viewer || actor?.via === viewer)

export const overdue = (task: ChatTask, today: string) => Boolean(!isFinished(task.state) && task.due && task.due < today)

export const compareTasks = (a: ChatTask, b: ChatTask) =>
  Number(needsDecision(b)) - Number(needsDecision(a)) ||
  Number(TASK_STATE[a.state].lane === 'closed') - Number(TASK_STATE[b.state].lane === 'closed') ||
  PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
  (a.due || NO_DATE).localeCompare(b.due || NO_DATE) ||
  a.createdAt.localeCompare(b.createdAt)

export const progressOf = (items: { state: TaskState }[]) => {
  const total = items.filter((task) => task.state !== 'canceled').length
  const done = items.filter((task) => task.state === 'completed').length
  const blocked = items.filter((task) => needsReview(task.state)).length
  return { total, done, blocked, progress: total ? Math.round((done / total) * 100) : 0 }
}

export const projectsOf = (tasks: Pick<ChatTask, 'project' | 'channel' | 'state' | 'priority' | 'due' | 'id'>[]) => {
  const names = new Set(tasks.map(({ project }) => project).filter(Boolean))
  return Array.from(names, (name) => {
    const items = tasks.filter(({ project }) => project === name)
    const active = items.filter((task) => !isFinished(task.state))
    return {
      name,
      ...progressOf(items),
      channels: [...new Set(items.map(({ channel }) => channel))].toSorted(),
      nextDue: active.flatMap(({ due }) => due || []).toSorted()[0] ?? null,
      urgent: active.filter((task) => task.priority === 'urgent').length,
      inProgress: active.filter((task) => task.state === 'claimed').length,
      waiting: active.filter((task) => task.state === 'waiting').length,
      readyIds: active.filter((task) => task.state === 'ready').map(({ id }) => id),
      reviewIds: items.filter((task) => needsReview(task.state)).map(({ id }) => id),
    }
  }).toSorted(
    (a, b) =>
      b.blocked - a.blocked ||
      b.urgent - a.urgent ||
      (a.nextDue ?? NO_DATE).localeCompare(b.nextDue ?? NO_DATE) ||
      a.progress - b.progress ||
      a.name.localeCompare(b.name, 'it')
  )
}
