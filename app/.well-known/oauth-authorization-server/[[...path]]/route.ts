import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider'

import { auth } from '@/lib/auth'
import { metadataRoute } from '@/lib/mcp/metadata'

export const { GET, OPTIONS } = metadataRoute(oauthProviderAuthServerMetadata(auth))
