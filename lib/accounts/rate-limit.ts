import 'server-only'
import { checkRateLimit } from '@vercel/firewall'
import { headers } from 'next/headers'

import { digestOf } from '../digest'

const RULES = {
  verificationIp: 'VERIFICATION_IP_RATE_LIMIT_ID',
  verificationEmail: 'VERIFICATION_EMAIL_RATE_LIMIT_ID',
  inviteRequest: 'INVITE_REQUEST_RATE_LIMIT_ID',
  adminAccess: 'ADMIN_ACCESS_RATE_LIMIT_ID',
} as const

export const rateLimited = async (rule: keyof typeof RULES, email?: string): Promise<boolean> => {
  const id = (process.env[RULES[rule]] ?? '').trim()
  if (!id) {
    return false
  }
  const rateLimitKey = email === undefined ? undefined : digestOf(email)
  const { rateLimited: exceeded, error } = await checkRateLimit(id, { rateLimitKey, headers: await headers(), timeout: 1500 })
  return exceeded || Boolean(error)
}
