// Eve imports this module by relative path: no 'server-only', no '@/' alias.
const LOCAL_ORIGIN = 'http://localhost:3000'
const { BETTER_AUTH_URL, V0_RUNTIME_URL, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL } = process.env

const productionOrigins = [VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL].filter(Boolean).map((host) => `https://${host}`)

// This origin is both the OAuth issuer and the base of every emailed link.
export const APP_URL = (BETTER_AUTH_URL ?? productionOrigins[0] ?? V0_RUNTIME_URL ?? LOCAL_ORIGIN).replace(/\/+$/, '')

// Read at call time: tests switch the environment.
export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production'
}

export function isDevServer(): boolean {
  return process.env.NODE_ENV === 'development'
}

export function trustedOrigins(): string[] {
  if (isProduction()) return productionOrigins
  if (!isDevServer()) return []
  return [LOCAL_ORIGIN, V0_RUNTIME_URL, process.env.V0_DEV_APP_URL, process.env.V0_BUILD_URL, process.env.V0_SANDBOX_URL].filter(
    (origin): origin is string => Boolean(origin),
  )
}
