import { requireMcpAuth } from '@better-auth/mcp'
import { createResourceServerChallenge } from '@better-auth/oauth-provider'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { APIError } from 'better-auth/api'

import { auth } from '@/lib/auth'
import { MCP_RESOURCE_METADATA_URL, MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { MCP_READ_SCOPE, MCP_SCOPES } from '@/lib/connections/scopes'
import { cors } from '@/lib/mcp/cors'
import { checkGrant } from '@/lib/mcp/grant'
import type { TokenFacts } from '@/lib/mcp/grant'
import { mcpHandler } from '@/lib/mcp/server'

export const maxDuration = 300

const { withCors, preflight } = cors({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, DPoP, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version',
})

const invalidToken = (request: Request, description: string): Response => {
  const error = new APIError('UNAUTHORIZED', { error: 'invalid_token', error_description: description })
  const challenge = createResourceServerChallenge(error, MCP_RESOURCE_URL, { request, challengeScopes: [...MCP_SCOPES] })
  const headers = new Headers(challenge?.headers)
  headers.set('Content-Type', 'application/json')
  return Response.json({ jsonrpc: '2.0', error: { code: -32_000, message: description }, id: null }, { status: 401, headers })
}

const bearerOf = (request: Request): string => request.headers.get('authorization')?.replace(/^(?:Bearer|DPoP)\s+/iu, '') ?? ''

const authorized = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === 'string' ? claims.sub : null
    const clientId = typeof claims.azp === 'string' ? claims.azp : null
    if (!userId || !clientId) {
      return invalidToken(request, 'The access token names no user or client.')
    }

    const token: TokenFacts = {
      userId,
      clientId,
      scopes: typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : [],
      issuedAt: typeof claims.iat === 'number' ? claims.iat : Number.NaN,
    }
    const grant = await checkGrant(token)
    if (!grant.ok) {
      return invalidToken(request, grant.reason)
    }

    const authInfo: AuthInfo = {
      token: bearerOf(request),
      clientId,
      scopes: grant.scopes,
      ...(typeof claims.exp === 'number' ? { expiresAt: claims.exp } : {}),
      resource: new URL(MCP_RESOURCE_URL),
      resourceMetadataUrl: MCP_RESOURCE_METADATA_URL,
      extra: { token },
    }
    request.auth = authInfo
    return await mcpHandler(request)
  },
  { resource: MCP_RESOURCE_URL, requiredScopes: [MCP_READ_SCOPE], challengeScopes: [...MCP_SCOPES] }
)

const handle = async (request: Request): Promise<Response> => withCors(await authorized(request))

export { handle as GET, handle as POST, handle as DELETE, preflight as OPTIONS }
