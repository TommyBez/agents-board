import type { Queryable } from '../db/queryable'
import { normalizeEmail } from './credentials'

export const adminEmail = (): string => {
  const { ADMIN_EMAIL = '' } = process.env
  if (!ADMIN_EMAIL) {
    throw new Error('ADMIN_EMAIL is not set.')
  }
  return normalizeEmail(ADMIN_EMAIL)
}

export const activeAccountSql = (alias: string): string => `${alias}."suspendedAt" is null`

export const isAdministrator = (email: string): boolean => normalizeEmail(email) === adminEmail()

export const findAdministrator = async (db: Queryable): Promise<{ id: string; handle: string } | null> => {
  const { rows } = await db.query<{ id: string; handle: string }>(
    `select u.id, profile.handle from "user" u join profile on profile."userId" = u.id
      where lower(u.email) = $1 and ${activeAccountSql('u')}
      limit 1`,
    [adminEmail()]
  )
  return rows[0] ?? null
}
