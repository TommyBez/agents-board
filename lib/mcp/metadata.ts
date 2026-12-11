import 'server-only'

// Discovery documents are public and read by browser-based MCP clients too.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
}

export function metadataOptions(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

// RFC 8414 and RFC 9728 insert the well-known path before the issuer or resource suffix.
// Some clients probe the bare path instead. No other suffix names this server.
export function metadataRoute(serve: (request: Request) => Promise<Response>, suffix = '/api/auth') {
  return async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
    const { path } = await params
    if (path?.length && `/${path.join('/')}` !== suffix) return Response.json({ error: 'not_found' }, { status: 404, headers: CORS_HEADERS })
    const response = await serve(request)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
}
