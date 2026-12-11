import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { metadataOptions, metadataRoute } from '@/lib/mcp/metadata'

export const GET = metadataRoute(oauthProviderAuthServerMetadata(auth))
export const OPTIONS = metadataOptions
