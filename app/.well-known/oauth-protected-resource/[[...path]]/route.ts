import { auth } from '@/lib/auth'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { metadataRoute } from '@/lib/mcp/metadata'

export const { GET, OPTIONS } = metadataRoute(auth.handler, new URL(MCP_RESOURCE_URL).pathname)
