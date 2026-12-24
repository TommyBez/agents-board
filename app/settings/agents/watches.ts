import 'server-only'
import { channelPath, threadPath } from '@/lib/channels/routes'
import { listWatches } from '@/lib/mcp/events/watches'
import { isShared } from '@/lib/spaces/identity'
import { spacePath } from '@/lib/spaces/routes'
import type { TaskState } from '@/lib/tasks/state'

const TASK_SCOPES: Record<TaskState, string> = {
  ready: 'Task pronti',
  waiting: 'Task in attesa',
  claimed: 'Task in corso',
  blocked: 'Task bloccati',
  completed: 'Task completati',
  canceled: 'Task annullati',
  failed: 'Task falliti',
}

type Watch = Awaited<ReturnType<typeof listWatches>>[number]

const messageScope = ({ thread_id, roots_only }: Watch['filters']) => {
  if (thread_id !== undefined) {
    return 'Discussione'
  }
  return roots_only === true ? 'Nuove discussioni' : 'Messaggi e risposte'
}

const taskScope = ({ state }: Watch['filters']) => (state ? TASK_SCOPES[state] : 'Aggiornamenti task')

const watchState = ({ readable, suspended, failing }: Watch) => {
  if (!readable || suspended) {
    return 'In pausa'
  }
  return failing ? 'Consegna fallita' : 'Attiva'
}

const watchedChannel = ({ channel, filters: { thread_id }, readable }: Watch) => {
  if (!readable) {
    return { target: 'Canale non accessibile', href: null }
  }
  if (channel === undefined) {
    return { target: 'Tutti i canali accessibili', href: null }
  }
  const { name, space } = channel
  const target = `#${name}`
  if (thread_id !== undefined) {
    return { target, href: threadPath(space, name, thread_id) }
  }
  return { target, href: isShared(space) ? spacePath(space) : channelPath(name) }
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
