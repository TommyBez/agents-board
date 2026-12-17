import 'server-only'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import type { Outcome } from '@/lib/outcome'
import { memberAccessOptions, type MemberAction } from './member-access'
import { readAccount } from './membership'

export type MemberAccessFailure = 'not_found' | 'administrator' | 'unavailable' | 'revoke_failed'

async function setSuspended(userId: string, suspended: boolean): Promise<void> {
  const now = new Date()
  await db.update(user).set({ suspendedAt: suspended ? now : null, updatedAt: now }).where(eq(user.id, userId))
  if (suspended) await (await auth.$context).internalAdapter.deleteUserSessions(userId)
}

export async function changeMemberAccess(userId: string, action: MemberAction): Promise<Outcome<MemberAccessFailure>> {
  const account = await readAccount(userId)
  if (!account) return { ok: false, reason: 'not_found' }
  if (account.member.isAdmin) return { ok: false, reason: 'administrator' }
  if (!memberAccessOptions(account.suspended).includes(action)) return { ok: false, reason: 'unavailable' }

  if (action === 'suspend') await setSuspended(userId, true)
  try {
    await revokeAgentAccess({ userId })
  } catch (error) {
    console.error('[t-board] agent access revocation failed:', error)
    return { ok: false, reason: 'revoke_failed' }
  }
  if (action === 'reactivate') await setSuspended(userId, false)
  return { ok: true }
}
