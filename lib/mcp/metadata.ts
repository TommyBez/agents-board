import 'server-only'
import { cors } from './cors'

const { withCors, preflight } = cors({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
})

export const metadataOptions = preflight

export const metadataRoute = (serve: (request: Request) => Promise<Response>, suffix = '/api/auth') =>
  async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
    const { path } = await params
    if (path?.length && `/${path.join('/')}` !== suffix) {
      return withCors(Response.json({ error: 'not_found' }, { status: 404 }))
    }
    return withCors(await serve(request))
  }
