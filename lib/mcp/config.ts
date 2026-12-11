import { APP_URL } from '@/lib/app-url'

// One definition shared by the authorization server (lib/auth.ts) and the MCP route.
// Tokens are audience-bound to this URL: it must be https, or http on localhost.
export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/, '')

export const MCP_READ_SCOPE = 'board:read'
export const MCP_WRITE_SCOPE = 'board:write'
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE] as const

export const OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const
export const OAUTH_SCOPES = [...OIDC_SCOPES, ...MCP_SCOPES]

// What a client gets when it registers without asking for specific scopes.
export const DEFAULT_CLIENT_SCOPES = ['openid', 'profile', 'offline_access', MCP_READ_SCOPE, MCP_WRITE_SCOPE]

export const MCP_LOGIN_PAGE = '/sign-in'
export const MCP_CONSENT_PAGE = '/consent'
