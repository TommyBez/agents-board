import { normalizeEmail } from './accounts/forms'

export const ADMIN_EMAIL = normalizeEmail(process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com')

export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && normalizeEmail(email) === ADMIN_EMAIL
}

// The stored role belongs to the Better Auth admin plugin. Application permissions follow the verified address.
export function isAdministrator(account: { email: string; emailVerified: boolean }): boolean {
  return account.emailVerified && isAdminEmail(account.email)
}
