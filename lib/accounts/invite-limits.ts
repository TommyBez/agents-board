import { DAY, MINUTE } from '../dates'

export { HOUR as ADMIN_ACCESS_TTL_MS } from '../dates'

export const INVITE_TTL_MS = 7 * DAY
export const ADMIN_ACCESS_COOLDOWN_MS = 5 * MINUTE

export const INVITE_REQUEST_LIMITS = { name: 120, note: 1000 } as const
export const HONEYPOT = 'website'
export const RESEND_INVITE = 'Invia di nuovo'
