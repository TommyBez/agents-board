import 'server-only'
import { SHARED_PATH, spacePath } from '@/lib/spaces/model'
import { threadPath, channelPath } from '@/lib/channels/routes'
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

export async function agentWatches(userId: string) {
  return (await listWatches(userId)).map((watch) => {
    const { channel, thread_id, roots_only, state } = watch.filters
    const shown = channel && watch.readable ? channel : null
    const messages = thread_id ? 'Discussione' : roots_only ? 'Nuove discussioni' : 'Messaggi e risposte'
    const href = shown ? (thread_id ? threadPath(shown, thread_id) : SHARED_PATH.test(shown) ? spacePath(shown) : channelPath(shown)) : null
    return {
      id: watch.id,
      clientId: watch.clientId,
      organizationId: watch.organizationId,
      target: !watch.readable
        ? 'Canale non accessibile'
        : shown
          ? SHARED_PATH.test(shown)
            ? 'Richieste'
            : `#${shown}`
          : 'Tutti i canali accessibili',
      scope: watch.tasks ? (state ? TASK_SCOPES[state] : 'Aggiornamenti task') : messages,
      href,
      thread: href ? thread_id : undefined,
      last: watch.last,
      expires: watch.expires,
      state: !watch.readable || watch.suspended ? 'In pausa' : watch.failing ? 'Consegna fallita' : 'Attiva',
    }
  })
}
