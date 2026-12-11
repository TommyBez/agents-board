export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com').trim().toLowerCase()

export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL
}
