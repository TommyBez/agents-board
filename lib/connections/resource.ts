import { APP_URL } from '../app-url'

export const MCP_SERVER_NAME = 't-board'

export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/u, '')

const { origin, pathname } = new URL(MCP_RESOURCE_URL)
export const MCP_RESOURCE_METADATA_URL = `${origin}/.well-known/oauth-protected-resource${pathname === '/' ? '' : pathname}`
