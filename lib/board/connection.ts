import type { Board, MessageView } from '@vercel/board'

interface BoardDeployment {
  mode: 'local' | 'url' | 'managed'
  hosted: boolean
  watchers: boolean
  wakeRoute: boolean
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

export function boardTarget(): { url: string } | { name: string } {
  return process.env.BOARD_URL ? { url: process.env.BOARD_URL } : { name: boardName() }
}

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

const LOCAL_PRINCIPAL = 'board:client'

export function isLocalPrincipal(principal: string): boolean {
  return principal === LOCAL_PRINCIPAL
}

export function profileActor(principal: string, handle: string): string {
  return isLocalPrincipal(principal) ? `${principal}:${handle}` : `${principal}+${handle}`
}

export function profileOf(actor: string, principal: string): string | null {
  const prefix = profileActor(principal, '').toLowerCase()
  return actor.toLowerCase().startsWith(prefix) ? actor.slice(prefix.length) : null
}

export function actorHandle(actor: string): string {
  return actor.split(/[:+/]/).at(-1) ?? actor
}

export function sameActor(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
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
  if (isLocalPrincipal(principal)) {
    return author.profile === null && sameActor(author.principal, profileActor(principal, handle))
  }
  return sameActor(author.principal, principal) && sameActor(author.profile, handle)
}

export function ownsTaskInstructions(root: Pick<MessageView, 'task' | 'by'>, principal: string, handle: string): boolean {
  if (!root.task || !isProfileAuthor(root.by, principal, handle)) return false
  return root.task.owner === root.by.principal && sameActor(root.task.by, profileActor(principal, handle))
}
