const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const ACCOUNT_PATHS = {
  signIn: '/sign-in',
  signUp: '/sign-up',
  adminAccess: '/sign-up/admin',
  requestInvite: '/request-invite',
  onboarding: '/onboarding',
  consent: '/consent',
  profile: '/profile',
  agents: '/settings/agents',
  admin: '/admin',
} as const

export const VERIFICATION_LINK_TTL_MS = HOUR
export const INVITE_TTL_MS = 7 * DAY
export const ADMIN_ACCESS_TTL_MS = HOUR
export const ADMIN_ACCESS_COOLDOWN_MS = 5 * MINUTE

const UNITS = [
  [DAY, 'un giorno', 'giorni'],
  [HOUR, 'un’ora', 'ore'],
  [MINUTE, 'un minuto', 'minuti'],
] as const

export function inItalian(ms: number): string {
  const [unit, one, many] = UNITS.find(([unit]) => ms % unit === 0) ?? UNITS[2]
  const count = Math.round(ms / unit)
  return count === 1 ? one : `${count} ${many}`
}

export function withQuery(path: string, query?: string | null): string {
  return query ? `${path}?${query}` : path
}

export const INVITE_PARAM = 'invite'

export function inviteUrl(origin: string, token: string): string {
  return `${origin}${ACCOUNT_PATHS.signUp}?${INVITE_PARAM}=${encodeURIComponent(token)}`
}
