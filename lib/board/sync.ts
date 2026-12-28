import 'server-only'
import type { Board } from '@vercel/board'
import { compileAccess } from '@vercel/board/access'
import { cache } from 'react'

import { asBoardError } from './errors'

type SyncBoard = Pick<Board, 'discovery' | 'syncs' | 'sync' | 'watchers' | 'me'>

const globalSync = cache(async (board: SyncBoard) => {
  const discovery = await board.discovery()
  if (discovery.sync.length || discovery.wake_by_path !== true) {
    return discovery.sync.length > 0
  }
  const [me, watchers] = await Promise.all([board.me(), board.watchers()])
  return !compileAccess(me.can).everywhere('manage') || watchers.some(({ sync }) => sync.length > 0)
})

const managedSync = cache(async (board: SyncBoard, channel?: string) => {
  try {
    const syncs = await board.syncs(channel === undefined ? undefined : { channel })
    return syncs.some(({ state }) => state === 'active')
  } catch (error) {
    const failure = asBoardError(error)
    return failure?.status !== 501 && failure?.code !== 'no_managed_sync'
  }
})

export const hasExternalSync = async (board: SyncBoard, { channel, thread }: { channel?: string; thread?: string } = {}) => {
  try {
    if (await globalSync(board)) {
      return true
    }
    const [managed, synced] = await Promise.all([managedSync(board, channel), thread === undefined ? null : board.sync(thread)])
    return managed || Boolean(synced?.targets.length)
  } catch {
    return true
  }
}
