import 'server-only'
import type { Board, Watcher } from '@vercel/board'
import { SYSTEM_HANDLE } from '@/lib/agents'

export const BOARD_PATH = '/api/board'

export function deployed() {
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development'
}

// An explicit BOARD_URL runs an SDK tail in a long-lived local process.
// A Vercel Function needs the managed Board and the deployment's own identity.
export function supportsWatchers() {
  return !deployed() || !process.env.BOARD_URL
}

// One subscription for the deployment. Never install a watcher per client.
// The system handle is reserved, so no user can accidentally post as this watcher.
export const boardWatchers = {
  [SYSTEM_HANDLE]: {
    tail: '',
    async run({ event }) {
      if (event.type !== 'message.posted' && !event.type.startsWith('task.')) return
      const { handleBoardEvent } = await import('./notifications')
      await handleBoardEvent(event)
    },
  },
} satisfies Record<string, Watcher>

// Standard Board operations register automatically. A client can subscribe before
// anyone has opened the workspace, so also await SDK registration on discovery.
// This request stays inside the SDK. No public registration or Board API route.
export async function registerWatcher(board: Pick<Board, 'fetch' | 'me'>) {
  if (!supportsWatchers()) return false
  if (!deployed()) {
    await board.me()
    return true
  }
  const response = await board.fetch(new Request(`https://board.invalid${BOARD_PATH}/watchers`, { method: 'POST' }))
  if (!response.ok) return false
  const result = await response.json()
  return result.path === BOARD_PATH && result.watch?.[SYSTEM_HANDLE]?.tail === ''
}
