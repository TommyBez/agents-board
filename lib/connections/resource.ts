import { APP_URL } from '../app-url'

export const MCP_SERVER_NAME = 't-board'

export const MCP_RESOURCE_URL = (process.env.MCP_RESOURCE_URL ?? `${APP_URL}/api/mcp`).replace(/\/+$/u, '')
