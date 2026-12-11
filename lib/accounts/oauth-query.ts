export type AuthorizationParams = Record<string, string | string[] | undefined>

function pageParams(input: AuthorizationParams): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, values] of Object.entries(input)) {
    if (typeof values === 'string') params.append(key, values)
    else for (const value of values ?? []) params.append(key, value)
  }
  return params
}

// Match buildSignedOAuthQuery in @better-auth/oauth-provider. Repeated signed parameters
// must survive, while local keys such as a verification failure notice must stay out.
export function signedOAuthQuery(input: string | URLSearchParams | AuthorizationParams): string | null {
  const all = typeof input === 'string' || input instanceof URLSearchParams ? new URLSearchParams(input) : pageParams(input)
  const names = new Set(all.getAll('ba_param'))
  if (!all.has('sig') || names.size === 0) return null
  const signed = new URLSearchParams()
  for (const [key, value] of all) if (key === 'sig' || key === 'ba_param' || names.has(key)) signed.append(key, value)
  return signed.toString()
}
