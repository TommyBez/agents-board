import type { Queryable } from '../db/queryable'
import { normalizeEmail } from './credentials'

export function adminEmail(): string {
  if (!process.env.ADMIN_EMAIL) throw new Error('ADMIN_EMAIL is not set.')
  return normalizeEmail(process.env.ADMIN_EMAIL)
}

export function activeAccountSql(alias: string): string {
  return `${alias}."suspendedAt" is null`
}

export function isAdministrator(email: string): boolean {
  return normalizeEmail(email) === adminEmail()
}

export async function findAdministrator(db: Queryable): Promise<{ id: string; handle: string } | null> {
  const { rows } = await db.query<{ id: string; handle: string }>(
    `select u.id, profile.handle from "user" u join profile on profile."userId" = u.id
      where lower(u.email) = $1 and ${activeAccountSql('u')}
      limit 1`,
    [adminEmail()],
  )
  return rows[0] ?? null
}
