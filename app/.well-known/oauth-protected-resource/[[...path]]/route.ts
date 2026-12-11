import { auth } from '@/lib/auth'
import { MCP_RESOURCE_URL } from '@/lib/mcp/config'
import { isKnownSuffix, metadataOptions, withMetadataCors } from '@/lib/mcp/metadata'

// RFC 9728 protected-resource metadata for /api/mcp, at the bare well-known path and at the
// path-inserted one (/.well-known/oauth-protected-resource/api/mcp). The mcp() plugin builds it.
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path } = await params
  if (!isKnownSuffix(path, new URL(MCP_RESOURCE_URL).pathname)) return withMetadataCors(Response.json({ error: 'not_found' }, { status: 404 }))
  return withMetadataCors(await auth.handler(request))
}

export const OPTIONS = metadataOptions
