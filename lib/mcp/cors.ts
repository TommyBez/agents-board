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
