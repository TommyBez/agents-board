import 'server-only'
import { board, type Board, type ChannelView } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { BOARD_PATH, boardWatchers } from './board/watch'
import { actorHandle, BOARD_CACHE, boardDeployment, sharedBoardOptions } from './board/connection'
import { pages } from './board/pages'

const hot = globalThis as typeof globalThis & { [BOARD_CACHE]?: Board }

function connect(): Board {
  const deployment = boardDeployment()
  const watchers = deployment.watchers ? { basePath: BOARD_PATH, watch: boardWatchers } : {}
  if (deployment.mode === 'local') return board({ backend: local(), ...watchers })
  return board({ ...sharedBoardOptions(), ...watchers })
}

export const team = hot[BOARD_CACHE] ?? connect()
if (process.env.NODE_ENV !== 'production') hot[BOARD_CACHE] = team

export async function actorNameMap(): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const all = pages(async (after) => {
    const page = await team.actors({ after, limit: 500 })
    return { items: page.actors, cursor: page.next }
  })
  for await (const actors of all) for (const actor of actors) names.set(actor.id, actorHandle(actor.handle))
  return names
}

export async function boardChannels(prefix?: string): Promise<ChannelView[]> {
  const channels: ChannelView[] = []
  const all = pages(async (after) => {
    const page = await team.channels({ limit: 500, prefix, after })
    return { items: page.channels, cursor: page.next }
  })
  for await (const items of all) channels.push(...items)
  return channels
}

export async function boardChannelExists(path: string): Promise<boolean> {
  return (await boardChannels(path)).some((channel) => channel.path === path)
}
