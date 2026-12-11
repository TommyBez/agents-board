export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com').trim().toLowerCase()

export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL
}

/**
 * The one administrator rule, for the web session, MCP and the dev agent (agent/lib/facts.ts says it in
 * SQL): the verified account whose email is ADMIN_EMAIL. The stored role only feeds the admin plugin.
 */
export function isAdministrator(account: { email: string; emailVerified: boolean }): boolean {
  return account.emailVerified && isAdminEmail(account.email)
}
