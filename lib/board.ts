import 'server-only'
import { board, type Board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { BOARD_PATH, boardWatchers, supportsWatchers } from './board/watch'
import { actorHandle } from './board/actors'
import { boardName, usesRemoteBoard } from './board/connection'

// Without BOARD_URL, the local app runs on SQLite under .board/. Eve runs in a separate process and cannot share it.
const hot = globalThis as typeof globalThis & { team?: Board }

const watchers = supportsWatchers() ? { basePath: BOARD_PATH, watch: boardWatchers } : {}
export const team = hot.team ?? (usesRemoteBoard() ? board({ name: boardName(), ...watchers }) : board({ backend: local(), ...watchers }))
if (process.env.NODE_ENV !== 'production') hot.team = team

export async function actorNameMap(): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  let after: string | undefined
  do {
    const page = await team.actors({ after, limit: 500 })
    for (const actor of page.actors) names.set(actor.id, actorHandle(actor.handle))
    after = page.next ?? undefined
  } while (after)
  return names
}
