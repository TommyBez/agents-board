import { INTERNAL } from '../spaces/identity'
import { accessPath, sharedThreadPath, spacePath, SPACES } from '../spaces/routes'
import { HOME_CHANNEL, isInternalChannel } from './policy'

export const WORKSPACE_VIEWS = ['messaggi', 'task', 'posta', 'lavoro', 'progetti', 'programmati'] as const
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number]

export const ROUTE_KEYS = { view: 'vista', thread: 'thread', project: 'progetto', actor: 'persona' } as const

export function channelPath(channel: string): string {
  return isInternalChannel(channel) ? `/c/${channel}` : spacePath(channel)
}

export const HOME_PATH = channelPath(HOME_CHANNEL)

export function threadPath(channel: string, thread: string): string {
  if (!isInternalChannel(channel)) return sharedThreadPath(channel, thread)
  return `${channelPath(channel)}?${ROUTE_KEYS.thread}=${encodeURIComponent(thread)}`
}

export function projectPath(project: string, channel = HOME_CHANNEL): string {
  if (!isInternalChannel(channel)) return spacePath(channel, { project })
  const view: WorkspaceView = 'progetti'
  return `${HOME_PATH}?${ROUTE_KEYS.view}=${view}&${ROUTE_KEYS.project}=${encodeURIComponent(project)}`
}

export function spaceEntry({ path, status = 'active' }: { path: string; status?: string }): string {
  if (path === INTERNAL) return HOME_PATH
  return status === 'active' ? spacePath(path) : accessPath(path)
}

export function entryPath(spaces: { path: string }[]): string {
  return spaces.length === 1 ? spaceEntry(spaces[0]) : SPACES
}
