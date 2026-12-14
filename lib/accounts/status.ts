import type { Queryable } from '../db/queryable'
import { normalizeEmail } from './credentials'

export function adminEmail(): string {
  if (!process.env.ADMIN_EMAIL) throw new Error('ADMIN_EMAIL is not set.')
  return normalizeEmail(process.env.ADMIN_EMAIL)
}

export const SUSPENDED_SQL = `"user"."suspendedAt" is not null`

export function isAdministrator(account: { email: string; emailVerified: boolean }): boolean {
  return account.emailVerified && normalizeEmail(account.email) === adminEmail()
}

export async function findAdministrator(db: Queryable): Promise<{ id: string; handle: string } | null> {
  const { rows } = await db.query<{ id: string; handle: string }>(
    `select "user".id, profile.handle from "user" join profile on profile."userId" = "user".id
      where lower("user".email) = $1 and not (${SUSPENDED_SQL})
      limit 1`,
    [adminEmail()],
  )
  return rows[0] ?? null
}
