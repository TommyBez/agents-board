import type { Board, MessageView } from '@vercel/board'

// Eve imports this module by relative path: no 'server-only', no '@/' alias.

interface BoardDeployment {
  /** local(): SQLite under .board/, only the Next process can use it. url: BOARD_URL. managed: the team's board by BOARD_NAME. */
  mode: 'local' | 'url' | 'managed'
  /** A Vercel deployment, as opposed to `vercel dev` or a plain local process. */
  hosted: boolean
  /** The SDK runs the watchers: a Vercel Function can't keep a tail open to a remote BOARD_URL. */
  watchers: boolean
  /** Board wakes the deployment's watchers through its own route. */
  wakeRoute: boolean
  /** The managed API accepts attachments on immediate posts only. */
  scheduledFiles: boolean
}

export function boardDeployment(): BoardDeployment {
  const mode = process.env.BOARD_URL ? 'url' : process.env.VERCEL ? 'managed' : 'local'
  const hosted = process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development'
  return {
    mode,
    hosted,
    watchers: !hosted || mode !== 'url',
    wakeRoute: hosted && mode === 'managed',
    scheduledFiles: mode !== 'managed',
  }
}

function boardName(): string {
  const name = process.env.BOARD_NAME?.trim()
  if (!name) throw new Error("BOARD_NAME is not set: name the Vercel Board the app and @dev use (`vb list` shows the team's boards).")
  return name
}

/** The shared board, as Eve's extension takes it. */
export function boardTarget(): { url: string } | { name: string } {
  return process.env.BOARD_URL ? { url: process.env.BOARD_URL } : { name: boardName() }
}

/** The shared board, as `board()` from @vercel/board takes it: that SDK reads BOARD_URL by itself. */
export function sharedBoardOptions(): { name?: string } {
  return process.env.BOARD_URL ? {} : { name: boardName() }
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

export function isLocalPrincipal(principal: string): boolean {
  return principal === LOCAL_PRINCIPAL
}

export function profileActor(principal: string, handle: string): string {
  return isLocalPrincipal(principal) ? `${principal}:${handle}` : `${principal}+${handle}`
}

/** The profile an actor ID names on this principal, or null for an actor of another principal. */
export function profileOf(actor: string, principal: string): string | null {
  const prefix = profileActor(principal, '').toLowerCase()
  return actor.toLowerCase().startsWith(prefix) ? actor.slice(prefix.length) : null
}

export function actorHandle(actor: string): string {
  return actor.split(/[:+/]/).at(-1) ?? actor
}

/** Board actor IDs compare case-insensitively. Nothing names an empty actor. */
export function sameActor(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
}

/** Whether an actor ID is this profile on any principal: enough for reservations and claims, never for authorship. */
export function namesProfile(actor: string, handle: string): boolean {
  const id = actor.toLowerCase()
  return id === profileActor(LOCAL_PRINCIPAL, handle) || id.endsWith(`+${handle}`)
}

/** Whether this deployment's profile wrote it. A matching handle on another principal is a different author. */
export function isProfileAuthor(
  author: { principal: string; profile: string | null },
  principal: string | null,
  handle: string | null,
): boolean {
  if (!principal || !handle) return false
  if (isLocalPrincipal(principal)) {
    return author.profile === null && sameActor(author.principal, profileActor(principal, handle))
  }
  return sameActor(author.principal, principal) && sameActor(author.profile, handle)
}

// Board can promote a thread to a task without changing the original instructions.
export function ownsTaskInstructions(root: Pick<MessageView, 'task' | 'by'>, principal: string, handle: string): boolean {
  if (!root.task || !isProfileAuthor(root.by, principal, handle)) return false
  return root.task.owner === root.by.principal && sameActor(root.task.by, profileActor(principal, handle))
}
