import 'server-only'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
}

export function metadataOptions(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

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
