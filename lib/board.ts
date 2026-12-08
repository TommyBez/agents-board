import 'server-only'
import { board, type Board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'

const globalForBoard = globalThis as unknown as { team?: Board }

// On Vercel the deployment talks to the team's real board through its OIDC token;
// locally it keeps a SQLite board under .board/ so the app runs without a login.
function createBoard(): Board {
  return process.env.VERCEL ? board() : board({ backend: local() })
}

export const team = globalForBoard.team ?? createBoard()
if (process.env.NODE_ENV !== 'production') globalForBoard.team = team

export const DEFAULT_CHANNELS = ['generale', 'ricerca', 'design', 'agenti'] as const
