// Placeholder: the OAuth-protected MCP server (requireMcpAuth + createMcpHandler) replaces this route.
export const runtime = 'nodejs'

export function POST() {
  return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32601, message: 'Server MCP non ancora disponibile.' } }, { status: 501 })
}
