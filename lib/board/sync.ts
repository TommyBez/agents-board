import 'server-only'
import type { Board } from '@vercel/board'
import { compileAccess } from '@vercel/board/access'

import { asBoardError } from './errors'

type SyncBoard = Pick<Board, 'discovery' | 'syncs' | 'sync' | 'watchers' | 'me'>

const isUnsupported = (error: unknown) => {
  const boardError = asBoardError(error)
  return boardError !== null && (boardError.status === 501 || boardError.code === 'no_managed_sync')
}

const hasManagedSync = async (board: SyncBoard, channel?: string): Promise<boolean> => {
  try {
    const syncs = await board.syncs(channel === undefined ? undefined : { channel })
    return syncs.length > 0
  } catch (error) {
    return !isUnsupported(error)
  }
}

const hasThreadSync = async (board: SyncBoard, thread: string): Promise<boolean> => {
  try {
    const synced = await board.sync(thread)
    return synced.targets.length > 0
  } catch (error) {
    return !isUnsupported(error)
  }
}

const hasWatcherSync = async (board: SyncBoard): Promise<boolean> => {
  try {
    const [me, watchers] = await Promise.all([board.me(), board.watchers()])
    if (!compileAccess(me.can).everywhere('manage')) {
      return true
    }
    return watchers.some((registration) => registration.sync.length > 0)
  } catch (error) {
    return !isUnsupported(error)
  }
}

export const hasExternalSync = async (board: SyncBoard, target: { channel?: string; thread?: string } = {}): Promise<boolean> => {
  let discovery: Awaited<ReturnType<SyncBoard['discovery']>>
  try {
    discovery = await board.discovery()
  } catch {
    return true
  }
  if (discovery.sync.length > 0) {
    return true
  }
  const checks = [
    hasManagedSync(board, target.channel),
    ...(target.thread === undefined ? [] : [hasThreadSync(board, target.thread)]),
    ...(discovery.wake_by_path === true ? [hasWatcherSync(board)] : []),
  ]
  const results = await Promise.all(checks)
  return results.some(Boolean)
}
