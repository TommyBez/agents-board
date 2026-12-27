import type { Board } from '@vercel/board'

import { DEV_PROFILE } from '../../lib/agents'
import { boardDeployment, sharedBoardOptions } from '../../lib/board/connection'

let client: Board | null | undefined

export const boardClient = async (): Promise<Board | null> => {
  if (client !== undefined) {
    return client
  }
  if (boardDeployment().mode === 'local') {
    return (client = null)
  }
  const { board } = await import('@vercel/board')
  return (client = board(sharedBoardOptions()))
}

export const appClient = async (): Promise<Board> => {
  const team = await boardClient()
  if (!team) {
    throw new Error('Il board non è raggiungibile.')
  }
  return team
}

export const devClient = async (): Promise<Board> => {
  const team = await appClient()
  return team.as(DEV_PROFILE)
}
