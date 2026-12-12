import 'server-only'
import type { Board, Watcher } from '@vercel/board'
import { SYSTEM_HANDLE } from '@/lib/agents'
import { boardDeployment } from './connection'

export const BOARD_PATH = '/api/board'

// One subscription for the deployment. Never install a watcher per client.
// The system handle is reserved, so no user can accidentally post as this watcher.
// Subscribers live outside the Board adapter and pick their own event types.
export const boardWatchers = {
  [SYSTEM_HANDLE]: {
    tail: '',
    async run({ event }) {
      const { handleBoardEvent } = await import('@/lib/board-events')
      await handleBoardEvent(event)
    },
  },
} satisfies Record<string, Watcher>

// Standard Board operations register automatically. A client can subscribe before
// anyone has opened the workspace, so also await SDK registration on discovery.
// This request stays inside the SDK. No public registration or Board API route.
export async function registerWatcher(board: Pick<Board, 'fetch' | 'me'>) {
  const deployment = boardDeployment()
  if (!deployment.watchers) return false
  if (!deployment.hosted) {
    await board.me()
    return true
  }
  const response = await board.fetch(new Request(`https://board.invalid${BOARD_PATH}/watchers`, { method: 'POST' }))
  if (!response.ok) return false
  const result = await response.json()
  return result.path === BOARD_PATH && result.watch?.[SYSTEM_HANDLE]?.tail === ''
}
