import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { isAdministrator } from '@/lib/admin'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'
import { isValidPersonHandle } from './handles'

export const profileColumns = { handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName }
export const accountSuspended = sql<boolean>`(coalesce(${user.banned}, false) and (${user.banExpires} is null or ${user.banExpires} > now()))`
export const accountNotSuspended = sql<boolean>`not ${accountSuspended}`

export async function readProfile(userId: string) {
  const [row] = await db.select(profileColumns).from(profile).where(eq(profile.userId, userId)).limit(1)
  return row
}

export async function personId(handle: string): Promise<string | null> {
  if (!isValidPersonHandle(handle)) return null
  const [person] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return person?.id ?? null
}

type Profile = { handle: string | null; firstName: string | null; lastName: string | null } | null | undefined

export function profileDetails(row: Profile) {
  const handle = row?.handle ?? null
  const firstName = row?.firstName?.trim() || null
  const lastName = row?.lastName?.trim() || null
  return { handle, firstName, lastName, onboarded: Boolean(handle && firstName && lastName) }
}

// MCP exposes this view to tools. Account email stays in the web session.
export function memberFor(account: { id: string; email: string; emailVerified: boolean }, row: Profile) {
  return { userId: account.id, isAdmin: isAdministrator(account), ...profileDetails(row) }
}
