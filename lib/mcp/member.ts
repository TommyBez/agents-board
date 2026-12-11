import 'server-only'
import { eq } from 'drizzle-orm'
import { isCompleteProfile } from '@/lib/board-actors'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'

/** The person an MCP client acts for, as the database says now (the server keeps no session). */
export interface McpMember {
  userId: string
  handle: string | null
  firstName: string | null
  lastName: string | null
  isAdmin: boolean
  onboarded: boolean
}

export type MemberCheck = { ok: true; member: McpMember } | { ok: false; reason: string }

/** The same gates as getSessionUser(): the account exists, its email is verified and it isn't banned. */
export async function loadMember(userId: string): Promise<MemberCheck> {
  const [row] = await db
    .select({
      userId: user.id,
      emailVerified: user.emailVerified,
      role: user.role,
      banned: user.banned,
      banExpires: user.banExpires,
      handle: profile.handle,
      firstName: profile.firstName,
      lastName: profile.lastName,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1)
  if (!row) return { ok: false, reason: 'The account that authorized this client no longer exists.' }
  if (!row.emailVerified) return { ok: false, reason: 'The account that authorized this client has not verified its email.' }
  if (row.banned && (!row.banExpires || row.banExpires > new Date())) return { ok: false, reason: 'The account that authorized this client is suspended.' }
  const firstName = row.firstName?.trim() || null
  const lastName = row.lastName?.trim() || null
  return {
    ok: true,
    member: {
      userId: row.userId,
      handle: row.handle,
      firstName,
      lastName,
      isAdmin: row.role === 'admin',
      // A handle from before the current rules must be chosen again in onboarding before any write.
      onboarded: isCompleteProfile({ handle: row.handle, firstName, lastName }),
    },
  }
}
