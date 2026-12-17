import { auth } from '@/lib/auth'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { metadataOptions, metadataRoute } from '@/lib/mcp/metadata'

export const GET = metadataRoute(auth.handler, new URL(MCP_RESOURCE_URL).pathname)
export const OPTIONS = metadataOptions
