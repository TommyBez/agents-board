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

export function withQuery(path: string, query?: string | null): string {
  return query ? `${path}?${query}` : path
}

export const INVITE_PARAM = 'invite'

export function invitePath(token: string): string {
  return `${ACCOUNT_PATHS.signUp}?${INVITE_PARAM}=${encodeURIComponent(token)}`
}
