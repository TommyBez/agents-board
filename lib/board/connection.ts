import type { Board } from '@vercel/board'

export const BOARD_CACHE = Symbol.for('t-board.board')

export const boardDeployment = () => {
  const { BOARD_URL = '', VERCEL = '', VERCEL_ENV } = process.env
  const hosted = VERCEL === '1' && VERCEL_ENV !== 'development'
  const managed = !BOARD_URL && Boolean(VERCEL)
  return {
    hosted,
    remote: managed || Boolean(BOARD_URL),
    watchers: !hosted || !BOARD_URL,
    wakeRoute: hosted && managed,
    scheduledFiles: !managed,
  }
}

export const sharedBoardOptions = (): { name?: string } => {
  const { BOARD_URL = '', BOARD_NAME = '' } = process.env
  if (BOARD_URL) {
    return {}
  }
  const name = BOARD_NAME.trim()
  if (!name) {
    throw new Error("BOARD_NAME is not set: name the Vercel Board the app and @dev use (`vb list` shows the team's boards).")
  }
  return { name }
}

const identities = new WeakMap<Board, { principal: string }>()

export const boardPrincipal = async (board: Board): Promise<string> => {
  const me = identities.get(board) ?? (await board.me())
  identities.set(board, me)
  return me.principal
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

export const isProfileAuthor = (author: { principal: string; profile: string | null }, principal: string, handle: string): boolean =>
  isLocalPrincipal(principal)
    ? author.profile === null && sameActor(author.principal, profileActor(principal, handle))
    : sameActor(author.principal, principal) && sameActor(author.profile, handle)
