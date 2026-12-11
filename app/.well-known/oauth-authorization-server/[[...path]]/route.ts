import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { isKnownSuffix, metadataOptions, METADATA_CORS_HEADERS } from '@/lib/mcp/metadata'

// RFC 8414 metadata for the issuer <origin>/api/auth: path-inserted (/.well-known/oauth-authorization-server/api/auth)
// and, for clients that only try the root, at the bare path.
const metadata = oauthProviderAuthServerMetadata(auth, { headers: METADATA_CORS_HEADERS })

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path } = await params
  if (!isKnownSuffix(path, '/api/auth')) return Response.json({ error: 'not_found' }, { status: 404, headers: METADATA_CORS_HEADERS })
  return metadata(request)
}

export const OPTIONS = metadataOptions
