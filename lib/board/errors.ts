import type { BoardError, TasksInChunksError } from '@vercel/board'

export const asBoardError = (error: unknown): BoardError | null => {
  if (typeof error !== 'object' || error === null) {
    return null
  }
  if (!('name' in error) || error.name !== 'BoardError' || !('code' in error) || typeof error.code !== 'string') {
    return null
  }
  return error as BoardError
}

export const isTasksInChunksError = (error: unknown): error is TasksInChunksError =>
  error instanceof Error && error.name === 'TasksInChunksError' && 'created' in error && Array.isArray(error.created)

export const needsChannel = (error: unknown): boolean => {
  const code = asBoardError(error)?.code
  return code === 'channel_tree_too_large' || code === 'not_supported'
}

const STALE_PAGE_CODES = new Set(['invalid_cursor', 'invalid_after', 'cursor_expired'])

export const isStalePage = (error: unknown): boolean => STALE_PAGE_CODES.has(asBoardError(error)?.code ?? '')
