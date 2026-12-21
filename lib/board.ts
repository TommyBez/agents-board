import 'server-only'
import { board } from '@vercel/board'
import type { Board, ChannelView } from '@vercel/board'
import { local } from '@vercel/board/backend-local'

import { actorHandle, BOARD_CACHE, boardDeployment, sharedBoardOptions } from './board/connection'
import { collectPages, pages } from './board/pages'
import { BOARD_PATH, boardWatchers } from './board/watch'

const hot = globalThis as typeof globalThis & { [BOARD_CACHE]?: Board }

const connect = (): Board => {
  const deployment = boardDeployment()
  const watchers = deployment.watchers ? { basePath: BOARD_PATH, watch: boardWatchers } : {}
  if (deployment.mode === 'local') {
    return board({ backend: local(), ...watchers })
  }
  return board({ ...sharedBoardOptions(), ...watchers })
}

export const team = hot[BOARD_CACHE] ?? connect()
if (process.env.NODE_ENV !== 'production') {
  hot[BOARD_CACHE] = team
}

export const actorNameMap = async (): Promise<Map<string, string>> => {
  const names = new Map<string, string>()
  const all = pages(async (after) => {
    const page = await team.actors({ after, limit: 500 })
    return { items: page.actors, cursor: page.next }
  })
  for await (const { items: actors } of all) {
    for (const actor of actors) {
      names.set(actor.id, actorHandle(actor.handle))
    }
  }
  return names
}

export const boardChannels = async (prefix?: string): Promise<ChannelView[]> => {
  const { items } = await collectPages(async (after) => {
    const page = await team.channels({ limit: 500, prefix, after })
    return { items: page.channels, cursor: page.next }
  })
  return items
}

export const boardChannelExists = async (path: string): Promise<boolean> => {
  const channels = await boardChannels(path)
  return channels.some((channel) => channel.path === path)
}
