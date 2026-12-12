import type { Board } from '@vercel/board'

export function usesRemoteBoard(): boolean {
  return Boolean(process.env.VERCEL || process.env.BOARD_URL)
}

// The managed API accepts attachments on immediate posts only. A local
// backend or an explicit Board server can schedule a post with files.
export function supportsScheduledFiles() {
  return !process.env.VERCEL || Boolean(process.env.BOARD_URL)
}

export function boardName(): string {
  const name = process.env.BOARD_NAME?.trim()
  if (!name) throw new Error("BOARD_NAME is not set: name the Vercel Board the app and @dev use (`vb list` shows the team's boards).")
  return name
}

const principals = new WeakMap<Board, Promise<string>>()

export function boardPrincipal(board: Board): Promise<string> {
  const cached = principals.get(board)
  if (cached) return cached
  const principal = board.me().then(
    (me) => me.principal,
    (error: unknown) => {
      principals.delete(board)
      throw error
    },
  )
  principals.set(board, principal)
  return principal
}

// The SDK uses a different principal per profile on local(), and one shared principal over HTTP.
const LOCAL_PRINCIPAL = 'board:client'

export function profileActor(principal: string, handle: string): string {
  return principal === LOCAL_PRINCIPAL ? `${principal}:${handle}` : `${principal}+${handle}`
}

export function namesProfile(actor: string, handle: string): boolean {
  const id = actor.toLowerCase()
  return id === profileActor(LOCAL_PRINCIPAL, handle) || id.endsWith(`+${handle}`)
}

export function isProfileAuthor(
  author: { principal: string; profile: string | null },
  principal: string | null,
  handle: string | null,
): boolean {
  if (!principal || !handle) return false
  if (principal === LOCAL_PRINCIPAL) {
    return author.profile === null && author.principal.toLowerCase() === profileActor(principal, handle.toLowerCase())
  }
  return author.principal.toLowerCase() === principal.toLowerCase() && author.profile?.toLowerCase() === handle.toLowerCase()
}
