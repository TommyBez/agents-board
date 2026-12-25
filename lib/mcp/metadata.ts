import 'server-only'

export const cors = (allowed: Record<string, string>) => ({
  withCors: (response: Response): Response => {
    for (const [name, value] of Object.entries(allowed)) {
      response.headers.set(name, value)
    }
    return response
  },
  preflight: () => new Response(null, { status: 204, headers: allowed }),
})

const { withCors, preflight } = cors({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
})

export const metadataRoute = (serve: (request: Request) => Promise<Response>, suffix = '/api/auth') => ({
  GET: async (request: Request, { params }: { params: Promise<{ path?: string[] }> }) => {
    const { path } = await params
    const served = path === undefined || `/${path.join('/')}` === suffix
    return withCors(served ? await serve(request) : Response.json({ error: 'not_found' }, { status: 404 }))
  },
  OPTIONS: preflight,
})
