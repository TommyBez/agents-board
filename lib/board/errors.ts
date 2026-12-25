import type { BoardError, TasksInChunksError } from '@vercel/board'

const isBoardError = (error: unknown): error is BoardError =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  error.name === 'BoardError' &&
  'code' in error &&
  typeof error.code === 'string'

export const asBoardError = (error: unknown): BoardError | null => (isBoardError(error) ? error : null)

export const orNull = async <Result>(request: Promise<Result>, missing = [404]): Promise<Result | null> => {
  try {
    return await request
  } catch (error) {
    if (missing.includes(asBoardError(error)?.status ?? 0)) {
      return null
    }
    throw error
  }
}

export const isTasksInChunksError = (error: unknown): error is TasksInChunksError =>
  error instanceof Error && error.name === 'TasksInChunksError' && 'created' in error && Array.isArray(error.created)

export const needsChannel = (error: unknown): boolean => {
  const code = asBoardError(error)?.code
  return code === 'channel_tree_too_large' || code === 'not_supported'
}

const STALE_PAGE_CODES = new Set(['invalid_cursor', 'invalid_after', 'cursor_expired'])

export const isStalePage = (error: unknown): boolean => STALE_PAGE_CODES.has(asBoardError(error)?.code ?? '')
