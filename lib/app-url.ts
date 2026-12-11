// The public origin of the app. BETTER_AUTH_URL should be the stable public URL in production:
// it is the OAuth issuer and the base of every link sent by email.
function resolveAppUrl(): string {
  const url =
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : (process.env.V0_RUNTIME_URL ?? 'http://localhost:3000'))
  return url.replace(/\/+$/, '')
}

export const APP_URL = resolveAppUrl()

/**
 * The signed OAuth query an authorization step was redirected with, exactly as the installed
 * oauthProviderClient picks it up (buildSignedOAuthQuery in @better-auth/oauth-provider): `sig` plus
 * at least one `ba_param`, keeping only `sig`, `ba_param` and the keys `ba_param` lists. Null when the
 * page is not part of an OAuth authorization. It says nothing about the signature: verify it on the server.
 */
export function signedOAuthQuery(input: string | URLSearchParams | Record<string, string | string[] | undefined>): string | null {
  const all = new URLSearchParams()
  if (typeof input === 'string' || input instanceof URLSearchParams) {
    for (const [key, value] of new URLSearchParams(input)) all.append(key, value)
  } else {
    for (const [key, value] of Object.entries(input)) for (const item of [value ?? []].flat()) all.append(key, item)
  }
  const names = new Set(all.getAll('ba_param'))
  if (!all.has('sig') || names.size === 0) return null
  const signed = new URLSearchParams()
  for (const [key, value] of all) if (key === 'sig' || key === 'ba_param' || names.has(key)) signed.append(key, value)
  return signed.toString()
}
