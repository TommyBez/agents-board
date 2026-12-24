'use server'

import { refresh } from 'next/cache'

import { MEMBER_ACTION_BUTTONS } from '@/components/admin/member-actions'
import { rejectRequest } from '@/lib/accounts/invite-requests'
import type { MemberAction } from '@/lib/accounts/member-access'
import { changeMemberAccess } from '@/lib/accounts/suspension'
import type { MemberAccessFailure } from '@/lib/accounts/suspension'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'

const ACCESS_FAILURES: Record<MemberAccessFailure, string> = {
  not_found: 'Utente non trovato.',
  administrator: 'Non puoi sospendere l’amministratore.',
  unavailable: 'Operazione non disponibile per questo account.',
  revoke_failed: `L’account resta sospeso. La revoca degli accessi degli agenti non è riuscita. Premi «${MEMBER_ACTION_BUTTONS.revoke.label}» per riprovare.`,
}

export const rejectInviteRequest = async (requestId: string): Promise<ActionResult> =>
  await runAction('administrator', async () => {
    const rejected = await rejectRequest(requestId)
    refresh()
    return rejected ? { ok: true } : { ok: false, error: 'Richiesta non trovata o già gestita.' }
  })

export const changeAccess = async (userId: string, action: MemberAction): Promise<ActionResult> =>
  await runAction('administrator', async () => {
    const outcome = await changeMemberAccess(userId, action)
    refresh()
    return outcome.ok ? outcome : { ok: false, error: ACCESS_FAILURES[outcome.reason] }
  })
