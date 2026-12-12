import { APP_URL } from '@/lib/app-url'

export const MCP_SERVER_NAME = 'bacheca'

// Tokens are audience-bound to this URL: it must be https, or http on localhost.
export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/, '')

// RFC 9728 path insertion: the metadata of https://host/api/mcp lives at /.well-known/oauth-protected-resource/api/mcp.
export const MCP_RESOURCE_METADATA_URL = (() => {
  const url = new URL(MCP_RESOURCE_URL)
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname === '/' ? '' : url.pathname}`
})()
