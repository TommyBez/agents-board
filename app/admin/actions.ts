'use server'

import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { applyMemberAction, type MemberAction } from '@/lib/accounts/member-access'
import { accountSuspended } from '@/lib/accounts/membership'
import { isAdminEmail } from '@/lib/admin'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { inviteMember, rejectRequest, revokeInvite } from '@/lib/invites'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { getSessionMember } from '@/lib/session'

const INVITE_ERROR = 'Operazione sugli inviti non riuscita, riprova.'

async function asAdmin(operation: (adminId: string) => Promise<AccountResult>, failure = GENERIC_ERROR): Promise<AccountResult> {
  try {
    const me = await getSessionMember()
    if (!me?.isAdmin) return { ok: false, error: 'Operazione riservata all’amministratore.' }
    return await operation(me.userId)
  } catch (error) {
    console.error('[bacheca] admin action failed:', error instanceof Error ? error.message : error)
    return { ok: false, error: failure }
  }
}

export async function approveInviteRequest(requestId: string) {
  return asAdmin((adminId) => inviteMember({ requestId }, adminId), INVITE_ERROR)
}

export async function rejectInviteRequest(requestId: string) {
  return asAdmin((adminId) => rejectRequest(requestId, adminId))
}

export async function sendDirectInvite(formData: FormData) {
  return asAdmin((adminId) => inviteMember({ email: field(formData, 'email') }, adminId), INVITE_ERROR)
}

export async function resendInviteAction(inviteId: string) {
  return asAdmin((adminId) => inviteMember({ inviteId }, adminId), INVITE_ERROR)
}

export async function revokeInviteAction(inviteId: string) {
  return asAdmin(() => revokeInvite(inviteId))
}

export async function changeMemberAccess(userId: string, action: MemberAction) {
  return asAdmin(async (adminId) => {
    if (typeof userId !== 'string' || !userId) return { ok: false, error: 'Utente non trovato.' }
    if (userId === adminId) return { ok: false, error: 'Non puoi sospendere il tuo account.' }
    const [target] = await db.select({ email: user.email, banned: accountSuspended }).from(user).where(eq(user.id, userId)).limit(1)
    if (!target) return { ok: false, error: 'Utente non trovato.' }
    if (isAdminEmail(target.email)) return { ok: false, error: 'Non puoi sospendere un amministratore.' }
    return applyMemberAction(target.banned, action, {
      suspend: async () => auth.api.banUser({ body: { userId, banReason: 'Sospeso dall’amministratore' }, headers: await headers() }),
      revoke: () => revokeAgentAccess({ userId }),
      reactivate: async () => auth.api.unbanUser({ body: { userId }, headers: await headers() }),
    })
  })
}
