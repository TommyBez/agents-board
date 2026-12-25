import 'server-only'
import { channelTitle } from '@/lib/channels/policy'
import { threadPath, channelPath } from '@/lib/channels/routes'
import { TASK_CHANGED } from '@/lib/mcp/events/contract'
import { listWatches } from '@/lib/mcp/events/watches'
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

const watchState = ({ readable, suspended, lastError }: Watch) => {
  if (!readable || suspended) {
    return 'In pausa'
  }
  return lastError === null ? 'Attiva' : 'Consegna fallita'
}

const watchedChannel = ({ filters: { channel, thread_id }, readable }: Watch) => {
  if (!readable) {
    return { target: 'Canale non accessibile', href: null }
  }
  if (channel === undefined) {
    return { target: 'Tutti i canali accessibili', href: null }
  }
  return { target: channelTitle(channel), href: thread_id === undefined ? channelPath(channel) : threadPath(channel, thread_id) }
}

export const agentWatches = async (userId: string) => {
  const watches = await listWatches(userId)
  return watches.map((watch) => {
    const { target, href } = watchedChannel(watch)
    return {
      id: watch.id,
      clientId: watch.clientId,
      organizationId: watch.owner.organizationId,
      target,
      scope: watch.name === TASK_CHANGED ? taskScope(watch.filters) : messageScope(watch.filters),
      href,
      thread: href === null ? undefined : watch.filters.thread_id,
      last: watch.last,
      expires: watch.expires,
      state: watchState(watch),
    }
  })
}
