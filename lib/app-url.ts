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
