import 'server-only'
import { listWatches } from '@/lib/mcp/events/watches'
import { channelPath, openPath } from '@/lib/spaces/routes'
import type { TaskState } from '@/lib/tasks/state'

const TASK_SCOPES: Record<TaskState, string> = {
  ready: 'Ready tasks',
  waiting: 'Waiting tasks',
  claimed: 'Tasks in progress',
  blocked: 'Blocked tasks',
  completed: 'Completed tasks',
  canceled: 'Canceled tasks',
  failed: 'Failed tasks',
}

type Watch = Awaited<ReturnType<typeof listWatches>>[number]

const messageScope = ({ thread_id, roots_only }: Watch['filters']) => {
  if (thread_id !== undefined) {
    return 'Conversation'
  }
  return roots_only === true ? 'New conversations' : 'Messages and replies'
}

const taskScope = ({ state }: Watch['filters']) => (state ? TASK_SCOPES[state] : 'Task updates')

const watchState = ({ readable, suspended, failing }: Watch) => {
  if (!readable || suspended) {
    return 'Paused'
  }
  return failing ? 'Delivery failed' : 'Active'
}

const watchedChannel = ({ channel, filters: { thread_id }, readable }: Watch) => {
  if (!readable) {
    return { target: 'Channel not accessible', href: null }
  }
  if (channel === undefined) {
    return { target: 'All accessible channels', href: null }
  }
  const { name, space } = channel
  const target = `#${name}`
  if (thread_id !== undefined) {
    return { target, href: openPath(space, thread_id) }
  }
  return { target, href: channelPath(space, name) }
}

export const agentWatches = async (userId: string) => {
  const watches = await listWatches(userId)
  return watches.map((watch) => {
    const { target, href } = watchedChannel(watch)
    return {
      id: watch.id,
      clientId: watch.clientId,
      organizationId: watch.organizationId,
      target,
      scope: watch.tasks ? taskScope(watch.filters) : messageScope(watch.filters),
      href,
      thread: href === null ? undefined : watch.filters.thread_id,
      last: watch.last,
      expires: watch.expires,
      state: watchState(watch),
    }
  })
}
