import 'server-only'
import { board, type Board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { boardName, devActor } from './dev-agent/authority'

const globalForBoard = globalThis as unknown as { team?: Board; principal?: Promise<string> }

// On Vercel the deployment talks to the team's board named by BOARD_NAME through its OIDC token. Locally, with
// BOARD_URL set (`npx @vercel/board serve`), board() uses that board, which the dev agent shares;
// without it the app keeps an in-process SQLite board under .board/ and runs without a login.
// The dev agent uses the same BOARD_NAME (agent/extensions/board.ts, agent/lib/facts.ts).
function createBoard(): Board {
  return process.env.VERCEL || process.env.BOARD_URL ? board({ name: boardName() }) : board({ backend: local() })
}

export const team = globalForBoard.team ?? createBoard()
if (process.env.NODE_ENV !== 'production') globalForBoard.team = team

// Listed even before anyone writes in it: the channel every visit opens on.
export const DEFAULT_CHANNELS = ['generale'] as const

/** The principal every person, and Dev, writes as: this deployment, or the local board's user. */
export function appPrincipal(): Promise<string> {
  globalForBoard.principal ??= team.me().then(
    (me) => me.principal,
    (error: unknown) => {
      globalForBoard.principal = undefined
      throw error
    },
  )
  return globalForBoard.principal
}

/** The actor Dev's tasks are reserved for with Board's native assignment. */
export async function devTaskActor(): Promise<string> {
  return devActor(await appPrincipal())
}
