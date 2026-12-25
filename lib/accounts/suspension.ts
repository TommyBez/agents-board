import 'server-only'
import { eq } from 'drizzle-orm'

import { auth } from '@/lib/auth'
import { revokeAgentAccess } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { demand, UserError } from '@/lib/user-error'

import { MEMBER_ACTION_BUTTONS, memberAccessOptions } from './member-access'
import type { MemberAction } from './member-access'
import { readAccount } from './membership'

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
