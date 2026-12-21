'use server'

import { refresh } from 'next/cache'

import { MEMBER_ACTION_BUTTONS, RESEND_INVITE } from '@/components/admin/member-actions'
import { approveRequest, rejectRequest } from '@/lib/accounts/invite-requests'
import type { MemberAction } from '@/lib/accounts/member-access'
import { changeMemberAccess } from '@/lib/accounts/suspension'
import type { MemberAccessFailure } from '@/lib/accounts/suspension'
import { inviteByEmail, resendInvite, revokeInvite } from '@/lib/accounts/workspace-invitations'
import type { InviteFailure } from '@/lib/accounts/workspace-invitations'
import { keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import type { Outcome } from '@/lib/outcome'
import { runAction } from '@/lib/run-action'

const REQUEST_UNAVAILABLE = 'Richiesta non trovata o già gestita.'

const INVITE_FAILURES: Record<Exclude<InviteFailure, 'unavailable'>, string> = {
  invalid_email: 'Indirizzo email non valido.',
  account_exists: 'Esiste già un account con questo indirizzo email.',
  concurrent_invite: 'Un altro invito per questo indirizzo è appena stato creato. Ricarica la pagina.',
  not_sent: `Invito creato, ma l’email non è partita. Riprova con «${RESEND_INVITE}» nella lista degli inviti.`,
}

const ACCESS_FAILURES: Record<MemberAccessFailure, string> = {
  not_found: 'Utente non trovato.',
  administrator: 'Non puoi sospendere l’amministratore.',
  unavailable: 'Operazione non disponibile per questo account.',
  revoke_failed: `L’account resta sospeso. La revoca degli accessi degli agenti non è riuscita. Premi «${MEMBER_ACTION_BUTTONS.revoke.label}» per riprovare.`,
}

const settled = <Reason extends string>(outcome: Outcome<Reason>, failures: Record<Reason, string>): ActionResult => {
  refresh()
  return outcome.ok ? outcome : { ok: false, error: failures[outcome.reason] }
}

const found = (done: boolean): Outcome<'unavailable'> => (done ? { ok: true } : { ok: false, reason: 'unavailable' })

const issueInvite = async (
  issue: (adminId: string) => Promise<Outcome<InviteFailure>>,
  unavailable = 'Invito non trovato o già usato.'
): Promise<ActionResult> =>
  await runAction(
    'administrator',
    async (me) => settled(await issue(me.userId), { ...INVITE_FAILURES, unavailable }),
    'Operazione sugli inviti non riuscita, riprova.'
  )

export const approveInviteRequest = async (requestId: string): Promise<ActionResult> =>
  await issueInvite(async (adminId) => await approveRequest(requestId, adminId), REQUEST_UNAVAILABLE)

export const rejectInviteRequest = async (requestId: string): Promise<ActionResult> =>
  await runAction('administrator', async () => settled(found(await rejectRequest(requestId)), { unavailable: REQUEST_UNAVAILABLE }))

export const sendDirectInvite = async (formData: FormData): Promise<ActionResult> =>
  await keepValues(
    formData,
    issueInvite(async (adminId) => await inviteByEmail(field(formData, 'email'), adminId))
  )

export const resendInviteAction = async (inviteId: string): Promise<ActionResult> =>
  await issueInvite(async (adminId) => await resendInvite(inviteId, adminId))

export const revokeInviteAction = async (inviteId: string): Promise<ActionResult> =>
  await runAction('administrator', async () =>
    settled(found(await revokeInvite(inviteId)), { unavailable: 'Invito non trovato, già usato o già revocato.' })
  )

export const changeAccess = async (userId: string, action: MemberAction): Promise<ActionResult> =>
  await runAction('administrator', async () => settled(await changeMemberAccess(userId, action), ACCESS_FAILURES))
