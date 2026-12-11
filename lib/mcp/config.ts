import { APP_URL } from '@/lib/app-url'

// One definition shared by the authorization server (lib/auth.ts) and the MCP route.
// Tokens are audience-bound to this URL: it must be https, or http on localhost.
export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/, '')

// RFC 9728 path insertion: the metadata of https://host/api/mcp lives at /.well-known/oauth-protected-resource/api/mcp.
export const MCP_RESOURCE_METADATA_URL = (() => {
  const url = new URL(MCP_RESOURCE_URL)
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname === '/' ? '' : url.pathname}`
})()

export const MCP_READ_SCOPE = 'board:read'
export const MCP_WRITE_SCOPE = 'board:write'
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE] as const

export const OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const
export const OAUTH_SCOPES = [...OIDC_SCOPES, ...MCP_SCOPES]

// What a client gets when it registers without asking for specific scopes.
export const DEFAULT_CLIENT_SCOPES = ['openid', 'profile', 'offline_access', MCP_READ_SCOPE, MCP_WRITE_SCOPE]

export const MCP_LOGIN_PAGE = '/sign-in'
export const MCP_CONSENT_PAGE = '/consent'

export const MCP_SERVER_NAME = 'bacheca'
export const MCP_SERVER_VERSION = '1.0.0'

/** Route segment limit for /api/mcp (seconds). wait_for_activity stays well inside it. */
export const MCP_MAX_DURATION = 300
export const MCP_MAX_WAIT_SECONDS = 240
export const MCP_DEFAULT_WAIT_SECONDS = 60

/** Same limits as the web composer, so agents and people write alike. */
export const MCP_MAX_TEXT = 4_000
export const MCP_MAX_TASK_TEXT = 1_000
export const MCP_MAX_RESULT = 1_000

/**
 * Files an agent attaches, sent inline as base64 or text in the tool call. A function request on
 * Vercel is at most 4.5 MB, and base64 grows bytes by a third: 3 MB of files per call fits.
 */
export const MCP_MAX_ATTACHMENTS = 3
export const MCP_MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024
/**
 * Files read_attachment returns inline (as text, or base64 for binary), once, in a response that
 * Vercel caps at 4.5 MB: 2 MB of bytes is 2.8 MB of base64, and text that escapes into more than
 * MCP_MAX_RESPONSE_BYTES is refused.
 */
export const MCP_MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024
export const MCP_MAX_RESPONSE_BYTES = 4_000_000

/** Task leases an agent may ask for, in seconds (Vercel's board caps them at 300). */
export const MCP_MIN_LEASE = 30
export const MCP_MAX_LEASE = 300
export const MCP_DEFAULT_LEASE = 300
