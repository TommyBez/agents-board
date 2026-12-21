const LOCAL_ORIGIN = 'http://localhost:3000'
const { BETTER_AUTH_URL, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL } = process.env

const productionOrigins = [VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL].filter(Boolean).map((host) => `https://${host}`)

export const APP_URL = (BETTER_AUTH_URL ?? productionOrigins[0] ?? LOCAL_ORIGIN).replace(/\/+$/u, '')

export const isProduction = (): boolean => process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production'

export const trustedOrigins = (): string[] => {
  if (isProduction()) {
    return productionOrigins
  }
  return process.env.NODE_ENV === 'development' ? [LOCAL_ORIGIN] : []
}
