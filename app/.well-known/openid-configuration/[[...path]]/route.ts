import { oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider'

import { auth } from '@/lib/auth'
import { metadataRoute } from '@/lib/mcp/metadata'

export const GET = metadataRoute(oauthProviderOpenIdConfigMetadata(auth))
export { metadataOptions as OPTIONS } from '@/lib/mcp/metadata'
