// Eve imports this module by relative path: it must not import 'server-only' or use the '@/' alias.
import type { Queryable } from '../db/queryable'
import { normalizeEmail } from './credentials'

export const ADMIN_EMAIL = normalizeEmail(process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com')

type AccountStatus = 'unverified' | 'suspended' | 'active'

export function accountStatus(account: { emailVerified: boolean; suspended: boolean }): AccountStatus {
  if (!account.emailVerified) return 'unverified'
  return account.suspended ? 'suspended' : 'active'
}

// Better Auth's role column grants nothing: the administrator is the verified ADMIN_EMAIL account.
export function isAdministrator(account: { email: string; emailVerified: boolean }): boolean {
  return account.emailVerified && normalizeEmail(account.email) === ADMIN_EMAIL
}

// The same rules in SQL, for queries over "user" joined to profile without table aliases.
// banExpires is compared in the database: the column has no time zone.
export const SUSPENDED_SQL = `(coalesce("user"."banned", false) and ("user"."banExpires" is null or "user"."banExpires" > now()))`
export const ACTIVE_ACCOUNT_SQL = `("user"."emailVerified" and not ${SUSPENDED_SQL})`
const ONBOARDED_SQL = `("profile"."onboardedAt" is not null)`
export const ACTIVE_MEMBER_SQL = `(${ACTIVE_ACCOUNT_SQL} and ${ONBOARDED_SQL})`

export async function findAdministrator(db: Queryable): Promise<{ id: string; handle: string } | null> {
  const { rows } = await db.query<{ id: string; handle: string }>(
    `select "user".id, profile.handle from "user" join profile on profile."userId" = "user".id
      where lower("user".email) = $1 and ${ACTIVE_MEMBER_SQL}
      limit 1`,
    [ADMIN_EMAIL],
  )
  return rows[0] ?? null
}
