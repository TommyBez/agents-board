import 'server-only'
import { board, type Board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { actorHandle } from './board/actors'
import { boardName, usesRemoteBoard } from './board/connection'

// Without BOARD_URL, the local app runs on SQLite under .board/. Eve runs in a separate process and cannot share it.
const hot = globalThis as typeof globalThis & { team?: Board }

export const team = hot.team ?? (usesRemoteBoard() ? board({ name: boardName() }) : board({ backend: local() }))
if (process.env.NODE_ENV !== 'production') hot.team = team

export async function actorNameMap(): Promise<Map<string, string>> {
  const actors = await team.actors()
  return new Map(actors.map((actor) => [actor.id, actorHandle(actor.handle)]))
}
