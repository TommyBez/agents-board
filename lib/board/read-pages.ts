import 'server-only'
import { BoardError } from '@vercel/board'
import { z } from 'zod'
import { MAX_CURSOR } from '@/lib/inputs'

const cursors = z.array(z.string().nullable())

export function readPositions(count: number, cursor?: string): (string | null)[] {
  if (!cursor) return Array(count).fill('')
  if (count === 1) return [cursor]
  try {
    return cursors.length(count).parse(JSON.parse(cursor))
  } catch {
    throw new BoardError('invalid_cursor', 'Invalid workspace page', 400)
  }
}

export function nextPosition(positions: (string | null)[]) {
  if (positions.length === 1) return positions[0]
  if (positions.every((p) => p === null)) return null
  const cursor = JSON.stringify(positions)
  if (cursor.length > MAX_CURSOR) throw new BoardError('invalid_cursor', 'Workspace page too large', 400)
  return cursor
}
