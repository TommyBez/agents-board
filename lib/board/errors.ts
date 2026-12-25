import type { BoardError, TasksInChunksError } from '@vercel/board'

const isBoardError = (error: unknown): error is BoardError => error instanceof Error && error.name === 'BoardError'

export const asBoardError = (error: unknown): BoardError | null => (isBoardError(error) ? error : null)

export const orNull = async <Result>(request: Promise<Result>, missing: (number | string)[] = [404]): Promise<Result | null> => {
  try {
    return await request
  } catch (error) {
    const failure = asBoardError(error)
    if (failure && (missing.includes(failure.status) || missing.includes(failure.code))) {
      return null
    }
    throw error
  }
}

export const isTasksInChunksError = (error: unknown): error is TasksInChunksError =>
  error instanceof Error && error.name === 'TasksInChunksError' && 'created' in error && Array.isArray(error.created)

export const NEEDS_CHANNEL = ['channel_tree_too_large', 'not_supported']
export const STALE_PAGE = ['invalid_cursor', 'invalid_after', 'cursor_expired']

export const isStalePage = (error: unknown) => STALE_PAGE.includes(asBoardError(error)?.code ?? '')
