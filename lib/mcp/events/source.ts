import 'server-only'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { registerWatcher } from '@/lib/board/watch'
import { queuesAvailable } from '@/lib/queue'

export const eventsEnabled = () => queuesAvailable() && boardDeployment().watchers

export const eventsAvailable = async () => {
  if (!eventsEnabled()) {
    return false
  }
  try {
    return await registerWatcher(team)
  } catch (error) {
    console.error('[t-board] board watcher not registered:', error)
    return false
  }
}
