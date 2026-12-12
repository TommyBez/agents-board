// Eve imports this module by relative path: no 'server-only', no '@/' alias.
import type { BoardError } from '@vercel/board'

// Next can bundle two copies of @vercel/board, so instanceof is unreliable.
export function asBoardError(error: unknown): BoardError | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('name' in error) || error.name !== 'BoardError' || !('code' in error) || typeof error.code !== 'string') return null
  return error as BoardError
}

// A cross-channel query the board refuses: the caller has to pick a channel.
export function needsChannel(error: unknown): boolean {
  const code = asBoardError(error)?.code
  return code === 'channel_tree_too_large' || code === 'not_supported'
}
