import { and, eq, isNull, sql } from 'drizzle-orm'

import type { Database } from '../db/database'
import { profile, user } from '../db/schema'
import { normalizeEmail } from './credentials'

export const adminEmail = (): string => {
  const { ADMIN_EMAIL = '' } = process.env
  if (!ADMIN_EMAIL) {
    throw new Error('ADMIN_EMAIL is not set.')
  }
  return normalizeEmail(ADMIN_EMAIL)
}

export const activeAccount = isNull(user.suspendedAt)

export const isAdministrator = (email: string): boolean => normalizeEmail(email) === adminEmail()

export const findAdministrator = async (db: Database): Promise<{ id: string; handle: string } | null> => {
  const [administrator] = await db
    .select({ id: user.id, handle: profile.handle })
    .from(user)
    .innerJoin(profile, eq(profile.userId, user.id))
    .where(and(eq(sql`lower(${user.email})`, adminEmail()), activeAccount))
    .limit(1)
  return administrator ?? null
}
