import { SHARED_PATH, sharedThreadPath } from '../spaces/model'
import { HOME_CHANNEL } from './policy'

export const WORKSPACE_VIEWS = ['messaggi', 'task', 'posta', 'lavoro', 'progetti', 'programmati'] as const
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number]

export const ROUTE_KEYS = { view: 'vista', thread: 'thread', project: 'progetto', actor: 'persona' } as const

export function channelPath(channel: string): string {
  return `/c/${channel}`
}

export const HOME_PATH = channelPath(HOME_CHANNEL)

export function threadPath(channel: string, thread: string): string {
  if (SHARED_PATH.test(channel)) return sharedThreadPath(channel, thread)
  return `${channelPath(channel)}?${ROUTE_KEYS.thread}=${encodeURIComponent(thread)}`
}

export function projectPath(name: string): string {
  const view: WorkspaceView = 'progetti'
  return `${HOME_PATH}?${ROUTE_KEYS.view}=${view}&${ROUTE_KEYS.project}=${encodeURIComponent(name)}`
}
