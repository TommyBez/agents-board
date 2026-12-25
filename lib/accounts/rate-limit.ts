import 'server-only'
import { checkRateLimit } from '@vercel/firewall'
import { headers } from 'next/headers'

import { digestOf } from '../digest'

export const rateLimited = async (variable: `${string}_RATE_LIMIT_ID`, email?: string): Promise<boolean> => {
  const id = (process.env[variable] ?? '').trim()
  if (!id) {
    return false
  }
  const rateLimitKey = email === undefined ? undefined : digestOf(email)
  const { rateLimited: exceeded, error } = await checkRateLimit(id, { rateLimitKey, headers: await headers(), timeout: 1500 })
  return exceeded || Boolean(error)
}
