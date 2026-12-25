import type { Board } from '@vercel/board'

import { DEV_PROFILE } from '../../lib/agents'
import { boardDeployment, sharedBoardOptions } from '../../lib/board/connection'
import { failureMessage } from '../../lib/db/failure'

let client: Board | undefined

export const boardClient = async (): Promise<Board | null> => {
  if (boardDeployment().mode === 'local') {
    return null
  }
  const { board } = await import('@vercel/board')
  return (client ??= board(sharedBoardOptions()))
}

export const devClient = async (): Promise<Board> => {
  const team = await boardClient()
  if (!team) {
    throw new Error('Il board non è raggiungibile.')
  }
  return team.as(DEV_PROFILE)
}

export const bestEffort = async (failure: string, act: (dev: Board) => Promise<unknown>): Promise<boolean> => {
  try {
    await act(await devClient())
    return true
  } catch (error) {
    console.warn(`[dev-agent] ${failure}:`, failureMessage(error))
    return false
  }
}
