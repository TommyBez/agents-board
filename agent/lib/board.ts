import type { Board } from '@vercel/board'
import { DEV_PROFILE } from '../../lib/agents'
import { boardDeployment, sharedBoardOptions } from '../../lib/board/connection'

let client: Board | null | undefined

// The in-process Board backend belongs to Next. Eve must reach a shared Board.
export async function boardClient(): Promise<Board | null> {
  if (client !== undefined) return client
  if (boardDeployment().mode === 'local') return (client = null)
  const { board } = await import('@vercel/board')
  return (client = board(sharedBoardOptions()))
}

export async function devClient(): Promise<Board> {
  const team = await boardClient()
  if (!team) throw new Error('Il board non è raggiungibile.')
  return team.as(DEV_PROFILE)
}
