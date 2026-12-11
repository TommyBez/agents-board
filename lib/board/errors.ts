import type { BoardError } from '@vercel/board'

// Next can bundle two copies of @vercel/board, so instanceof is unreliable.
export function asBoardError(error: unknown): BoardError | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('name' in error) || error.name !== 'BoardError' || !('code' in error) || typeof error.code !== 'string') return null
  return error as BoardError
}
