import 'server-only'

export const metadataRoute = (serve: (request: Request) => Promise<Response>, suffix = '/api/auth') =>
  async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
    const { path } = await params
    if (path && `/${path.join('/')}` !== suffix) {
      return Response.json({ error: 'not_found' }, { status: 404 })
    }
    return await serve(request)
  }
