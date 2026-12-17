import 'server-only'

export function cors(allowed: Record<string, string>) {
  return {
    withCors(response: Response): Response {
      const headers = new Headers(response.headers)
      for (const [key, value] of Object.entries(allowed)) headers.set(key, value)
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    },
    preflight: () => new Response(null, { status: 204, headers: allowed }),
  }
}
