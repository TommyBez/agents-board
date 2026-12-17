import type { BoardError, TasksInChunksError } from '@vercel/board'

export function asBoardError(error: unknown): BoardError | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('name' in error) || error.name !== 'BoardError' || !('code' in error) || typeof error.code !== 'string') return null
  return error as BoardError
}

export function isTasksInChunksError(error: unknown): error is TasksInChunksError {
  return error instanceof Error && error.name === 'TasksInChunksError' && 'created' in error && Array.isArray(error.created)
}

export function needsChannel(error: unknown): boolean {
  const code = asBoardError(error)?.code
  return code === 'channel_tree_too_large' || code === 'not_supported'
}

const STALE_PAGE_CODES = new Set(['invalid_cursor', 'invalid_after', 'cursor_expired'])

export function isStalePage(error: unknown): boolean {
  return STALE_PAGE_CODES.has(asBoardError(error)?.code ?? '')
}
