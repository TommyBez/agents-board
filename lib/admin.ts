import 'server-only'
import { desc, eq, getTableColumns, sql } from 'drizzle-orm'

import { readAccount, suspended } from '@/lib/accounts/membership'
import { adminEmail } from '@/lib/accounts/status'
import { auth } from '@/lib/auth'
import { revokeAgentAccess } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { archivedChannel, invite, inviteRequest, profile, user } from '@/lib/db/schema'
import { demand, UserError } from '@/lib/user-error'

export const pendingRequests = async () =>
  await db.select().from(inviteRequest).where(eq(inviteRequest.status, 'pending')).orderBy(desc(inviteRequest.createdAt)).limit(500)

const inviteStatus = sql<'pending' | 'used' | 'revoked' | 'expired'>`case
  when ${invite.usedAt} is not null then 'used'
  when ${invite.revokedAt} is not null then 'revoked'
  when ${invite.expiresAt} <= now() then 'expired'
  else 'pending'
end`

export const listInvites = async () =>
  await db
    .select({ ...getTableColumns(invite), status: inviteStatus })
    .from(invite)
    .orderBy(desc(invite.createdAt))
    .limit(500)

export const listMembers = async () =>
  await db
    .select({
      ...getTableColumns(user),
      isAdmin: sql<boolean>`lower(${user.email}) = ${adminEmail()}`,
      suspended,
      handle: profile.handle,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .orderBy(desc(user.createdAt))
    .limit(500)

export const archivedChannels = async () =>
  await db
    .select({ ...getTableColumns(archivedChannel), archivedBy: profile.handle })
    .from(archivedChannel)
    .leftJoin(profile, eq(profile.userId, archivedChannel.archivedBy))
    .orderBy(desc(archivedChannel.archivedAt))

export const MEMBER_ACTION_BUTTONS = {
  suspend: { label: 'Sospendi', danger: true },
  revoke: { label: 'Revoca accessi agenti', danger: true },
  reactivate: { label: 'Riattiva' },
}

export type MemberAction = keyof typeof MEMBER_ACTION_BUTTONS

export const memberAccessOptions = (isSuspended: boolean): MemberAction[] => (isSuspended ? ['revoke', 'reactivate'] : ['suspend'])

const setSuspension = async (userId: string, suspendedAt: Date | null): Promise<void> => {
  await db.update(user).set({ suspendedAt, updatedAt: new Date() }).where(eq(user.id, userId))
}

export const changeMemberAccess = async (userId: string, action: MemberAction): Promise<void> => {
  const account = await readAccount(userId)
  demand(account, 'Utente non trovato.')
  demand(!account.isAdmin, 'Non puoi sospendere l’amministratore.')
  demand(memberAccessOptions(account.suspended).includes(action), 'Operazione non disponibile per questo account.')

  if (action === 'suspend') {
    await setSuspension(userId, new Date())
    const { internalAdapter } = await auth.$context
    await internalAdapter.deleteUserSessions(userId)
  }
  try {
    await revokeAgentAccess({ userId })
  } catch (error) {
    console.error('[t-board] agent access revocation failed:', error)
    throw new UserError(
      `L’account resta sospeso. La revoca degli accessi degli agenti non è riuscita. Premi «${MEMBER_ACTION_BUTTONS.revoke.label}» per riprovare.`,
      { cause: error }
    )
  }
  if (action === 'reactivate') {
    await setSuspension(userId, null)
  }
}
