import { requireMcpAuth } from '@better-auth/mcp'
import { createResourceServerChallenge } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { auth } from '@/lib/auth'
import { getOAuthClientInfo, hasConsent } from '@/lib/mcp/clients'
import { MCP_READ_SCOPE, MCP_RESOURCE_METADATA_URL, MCP_RESOURCE_URL, MCP_SCOPES } from '@/lib/mcp/config'
import type { McpAuthExtra } from '@/lib/mcp/context'
import { loadMember } from '@/lib/mcp/member'
import { mcpHandler } from '@/lib/mcp/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// wait_for_activity holds a request up to MCP_MAX_WAIT_SECONDS (240): keep this literal above it.
export const maxDuration = 300

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, DPoP, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version',
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** A 401 with the RFC 9728 challenge, for a valid token whose user or client lost access since it was issued. */
function invalidToken(request: Request, description: string): Response {
  const error = new APIError('UNAUTHORIZED', { error: 'invalid_token', error_description: description })
  const challenge = createResourceServerChallenge(error, MCP_RESOURCE_URL, { request, challengeScopes: [...MCP_SCOPES] })
  const headers = new Headers(challenge?.headers)
  headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: description }, id: null }), { status: 401, headers })
}

function bearerOf(request: Request): string {
  return request.headers.get('authorization')?.replace(/^(Bearer|DPoP)\s+/i, '') ?? ''
}

// Better Auth verifies the JWT (signature, issuer, audience = this resource, expiry, board:read) and
// answers 401/403 challenges; then, because the server is stateless, every request re-checks that the
// person may still act and the client is still authorized, before any tool runs.
const authorized = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === 'string' ? claims.sub : null
    const clientId = typeof claims.azp === 'string' ? claims.azp : null
    if (!userId || !clientId) return invalidToken(request, 'The access token names no user or client.')

    const [check, consent, client] = await Promise.all([loadMember(userId), hasConsent(userId, clientId), getOAuthClientInfo(clientId)])
    if (!check.ok) return invalidToken(request, check.reason)
    if (!consent || !client) return invalidToken(request, 'This client is no longer authorized: connect it again.')

    const extra: McpAuthExtra = { userId, member: check.member, clientName: client.name }
    const authInfo: AuthInfo = {
      token: bearerOf(request),
      clientId,
      scopes: typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : [],
      ...(typeof claims.exp === 'number' ? { expiresAt: claims.exp } : {}),
      resource: new URL(MCP_RESOURCE_URL),
      resourceMetadataUrl: MCP_RESOURCE_METADATA_URL,
      extra: { ...extra },
    }
    request.auth = authInfo
    return mcpHandler(request)
  },
  { resource: MCP_RESOURCE_URL, requiredScopes: [MCP_READ_SCOPE], challengeScopes: [...MCP_SCOPES] },
)

async function handle(request: Request): Promise<Response> {
  return withCors(await authorized(request))
}

export { handle as GET, handle as POST, handle as DELETE }

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}
