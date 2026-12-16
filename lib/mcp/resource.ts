import { APP_URL } from '@/lib/app-url'

export const MCP_SERVER_NAME = 't-board'

export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/, '')

export const MCP_RESOURCE_METADATA_URL = (() => {
  const url = new URL(MCP_RESOURCE_URL)
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname === '/' ? '' : url.pathname}`
})()
