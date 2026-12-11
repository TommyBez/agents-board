import 'server-only'
import { eq } from 'drizzle-orm'
import { accountNotSuspended, memberFor, profileColumns } from '@/lib/accounts/membership'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'

export type McpMember = ReturnType<typeof memberFor>

type MemberCheck = { ok: true; member: McpMember } | { ok: false; reason: string }

// A long-running MCP call can outlive a suspension or account deletion. Never cache this lookup.
export async function loadMember(userId: string): Promise<MemberCheck> {
  const [row] = await db
    .select({
      account: { id: user.id, email: user.email, emailVerified: user.emailVerified },
      notSuspended: accountNotSuspended,
      details: profileColumns,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1)
  if (!row) return { ok: false, reason: 'The account that authorized this client no longer exists.' }
  const { account, details } = row
  if (!account.emailVerified) return { ok: false, reason: 'The account that authorized this client has not verified its email.' }
  if (!row.notSuspended) return { ok: false, reason: 'The account that authorized this client is suspended.' }
  return { ok: true, member: memberFor(account, details) }
}
