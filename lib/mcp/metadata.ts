import 'server-only'

// Discovery documents are public and read by browser-based MCP clients too.
export const METADATA_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
}

export function withMetadataCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(METADATA_CORS_HEADERS)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export function metadataOptions(): Response {
  return new Response(null, { status: 204, headers: METADATA_CORS_HEADERS })
}

/** Path-inserted well-known URLs (RFC 8414 / RFC 9728) only exist for our own issuer and resource paths. */
export function isKnownSuffix(path: string[] | undefined, expected: string): boolean {
  const suffix = path && path.length > 0 ? `/${path.join('/')}` : ''
  return suffix === '' || suffix === expected
}
