export const ACCOUNT_PATHS = {
  signIn: '/sign-in',
  signUp: '/sign-up',
  invite: '/invite',
  adminAccess: '/sign-up/admin',
  requestInvite: '/request-invite',
  onboarding: '/onboarding',
  consent: '/consent',
  profile: '/profile',
  agents: '/settings/agents',
  admin: '/admin',
} as const

export const withQuery = (path: string, query?: string | null): string =>
  typeof query === 'string' && query !== '' ? `${path}?${query}` : path

export const TOKEN_PARAM = 'token'

export const invitePath = (token: string): string =>
  withQuery(ACCOUNT_PATHS.invite, new URLSearchParams({ [TOKEN_PARAM]: token }).toString())
