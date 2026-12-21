import type { Board } from '@vercel/board'

export const BOARD_CACHE = Symbol.for('t-board.board')

interface BoardDeployment {
  mode: 'local' | 'url' | 'managed'
  hosted: boolean
  watchers: boolean
  wakeRoute: boolean
  scheduledFiles: boolean
}

const boardMode = (): BoardDeployment['mode'] => {
  const { BOARD_URL = '', VERCEL = '' } = process.env
  if (BOARD_URL) {
    return 'url'
  }
  return VERCEL ? 'managed' : 'local'
}

export const boardDeployment = (): BoardDeployment => {
  const mode = boardMode()
  const hosted = process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development'
  return {
    mode,
    hosted,
    watchers: !hosted || mode !== 'url',
    wakeRoute: hosted && mode === 'managed',
    scheduledFiles: mode !== 'managed',
  }
}

const boardName = (): string => {
  const name = (process.env.BOARD_NAME ?? '').trim()
  if (!name) {
    throw new Error("BOARD_NAME is not set: name the Vercel Board the app and @dev use (`vb list` shows the team's boards).")
  }
  return name
}

export const boardTarget = (): { url: string } | { name: string } => {
  const { BOARD_URL = '' } = process.env
  return BOARD_URL ? { url: BOARD_URL } : { name: boardName() }
}

export const sharedBoardOptions = (): { name?: string } => (boardMode() === 'url' ? {} : { name: boardName() })

const principals = new WeakMap<Board, Promise<string>>()

const readPrincipal = async (board: Board): Promise<string> => {
  try {
    const { principal } = await board.me()
    return principal
  } catch (error) {
    principals.delete(board)
    throw error
  }
}

export const boardPrincipal = async (board: Board): Promise<string> => {
  const cached = principals.get(board)
  if (cached) {
    return await cached
  }
  const principal = readPrincipal(board)
  principals.set(board, principal)
  return await principal
}

const LOCAL_PRINCIPAL = 'board:client'

export const isLocalPrincipal = (principal: string): boolean => principal === LOCAL_PRINCIPAL

export const profileActor = (principal: string, handle: string): string =>
  isLocalPrincipal(principal) ? `${principal}:${handle}` : `${principal}+${handle}`

export const profileOf = (actor: string, principal: string): string | null => {
  const prefix = profileActor(principal, '').toLowerCase()
  return actor.toLowerCase().startsWith(prefix) ? actor.slice(prefix.length) : null
}

export const actorHandle = (actor: string): string => actor.split(/[:+/]/u).at(-1) ?? actor

export const sameActor = (a: string | null | undefined, b: string | null | undefined): boolean =>
  typeof a === 'string' && a !== '' && a.toLowerCase() === b?.toLowerCase()

export const namesProfile = (actor: string, handle: string): boolean => {
  const id = actor.toLowerCase()
  return id === profileActor(LOCAL_PRINCIPAL, handle) || id.endsWith(`+${handle}`)
}

export const isProfileAuthor = (
  author: { principal: string; profile: string | null },
  principal: string | null,
  handle: string | null
): boolean => {
  if (principal === null || handle === null) {
    return false
  }
  if (isLocalPrincipal(principal)) {
    return author.profile === null && sameActor(author.principal, profileActor(principal, handle))
  }
  return sameActor(author.principal, principal) && sameActor(author.profile, handle)
}
