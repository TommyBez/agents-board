export const MCP_READ_SCOPE = 'board:read'
export const MCP_WRITE_SCOPE = 'board:write'
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE] as const

const SCOPES: { scope: string; label: string; byDefault: boolean }[] = [
  { scope: 'openid', label: 'Read your identifier', byDefault: true },
  { scope: 'profile', label: 'See your name and handle', byDefault: true },
  { scope: 'email', label: 'See your email address', byDefault: false },
  { scope: 'offline_access', label: 'Stay connected until revoked', byDefault: true },
  {
    scope: MCP_READ_SCOPE,
    label: 'Read messages, files and tasks and receive notifications in your channels, including private ones',
    byDefault: true,
  },
  {
    scope: MCP_WRITE_SCOPE,
    label: 'Post and schedule messages, manage tasks and create channels on your behalf',
    byDefault: true,
  },
]

export const OAUTH_SCOPES = SCOPES.map(({ scope }) => scope)
export const DEFAULT_CLIENT_SCOPES = SCOPES.filter(({ byDefault }) => byDefault).map(({ scope }) => scope)

export const scopeLabel = (scope: string): string => SCOPES.find((known) => known.scope === scope)?.label ?? scope
