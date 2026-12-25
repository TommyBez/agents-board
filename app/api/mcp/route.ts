import { requireMcpAuth } from '@better-auth/mcp'
import { createResourceServerChallenge } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'

import { auth } from '@/lib/auth'
import { MCP_RESOURCE_METADATA_URL, MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { MCP_READ_SCOPE, MCP_SCOPES } from '@/lib/connections/scopes'
import { checkGrant } from '@/lib/mcp/grant'
import { mcpHandler } from '@/lib/mcp/server'

export const maxDuration = 300

const invalidToken = (request: Request, description: string): Response => {
  const error = new APIError('UNAUTHORIZED', { error: 'invalid_token', error_description: description })
  const challenge = createResourceServerChallenge(error, MCP_RESOURCE_URL, { request, challengeScopes: [...MCP_SCOPES] })
  const headers = new Headers(challenge?.headers)
  headers.set('Content-Type', 'application/json')
  return Response.json({ jsonrpc: '2.0', error: { code: -32_000, message: description }, id: null }, { status: 401, headers })
}

const authorized = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === 'string' ? claims.sub : ''
    const clientId = typeof claims.azp === 'string' ? claims.azp : ''
    if (!userId || !clientId) {
      return invalidToken(request, 'The access token names no user or client.')
    }

    const token = {
      userId,
      clientId,
      scopes: typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : [],
      issuedAt: typeof claims.iat === 'number' ? claims.iat : Number.NaN,
    }
    const grant = await checkGrant(token)
    if (!grant.ok) {
      return invalidToken(request, grant.reason)
    }

    request.auth = {
      token: request.headers.get('authorization')?.replace(/^(?:Bearer|DPoP)\s+/iu, '') ?? '',
      clientId,
      scopes: grant.scopes,
      ...(typeof claims.exp === 'number' ? { expiresAt: claims.exp } : {}),
      resource: new URL(MCP_RESOURCE_URL),
      resourceMetadataUrl: MCP_RESOURCE_METADATA_URL,
      extra: { token },
    }
    return await mcpHandler(request)
  },
  { resource: MCP_RESOURCE_URL, requiredScopes: [MCP_READ_SCOPE], challengeScopes: [...MCP_SCOPES] }
)

export { authorized as GET, authorized as POST, authorized as DELETE }
