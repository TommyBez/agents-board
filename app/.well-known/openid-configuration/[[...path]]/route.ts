import { oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { isKnownSuffix, metadataOptions, METADATA_CORS_HEADERS } from '@/lib/mcp/metadata'

// OpenID discovery for clients that look it up path-inserted; /api/auth/.well-known/openid-configuration
// is served by the auth route itself.
const metadata = oauthProviderOpenIdConfigMetadata(auth, { headers: METADATA_CORS_HEADERS })

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path } = await params
  if (!isKnownSuffix(path, '/api/auth')) return Response.json({ error: 'not_found' }, { status: 404, headers: METADATA_CORS_HEADERS })
  return metadata(request)
}

export const OPTIONS = metadataOptions
