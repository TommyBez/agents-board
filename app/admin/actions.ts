'use server'

import { refresh } from 'next/cache'
import { keepValues, type ActionResult } from '@/lib/action-result'
import { approveRequest, rejectRequest } from '@/lib/accounts/invite-requests'
import type { MemberAction } from '@/lib/accounts/member-access'
import { changeMemberAccess, type MemberAccessFailure } from '@/lib/accounts/suspension'
import { inviteByEmail, resendInvite, revokeInvite, type InviteFailure } from '@/lib/accounts/workspace-invitations'
import { field } from '@/lib/form-data'
import type { Outcome } from '@/lib/outcome'
import { runAction } from '@/lib/run-action'
import { MEMBER_ACTION_BUTTONS, RESEND_INVITE } from '@/components/admin/member-actions'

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

function settled<Reason extends string>(outcome: Outcome<Reason>, failures: Record<Reason, string>): ActionResult {
  refresh()
  return outcome.ok ? outcome : { ok: false, error: failures[outcome.reason] }
}

function found(done: boolean): Outcome<'unavailable'> {
  return done ? { ok: true } : { ok: false, reason: 'unavailable' }
}

function issueInvite(issue: (adminId: string) => Promise<Outcome<InviteFailure>>, unavailable = 'Invito non trovato o già usato.'): Promise<ActionResult> {
  return runAction(
    'administrator',
    async (me) => settled(await issue(me.userId), { ...INVITE_FAILURES, unavailable }),
    'Operazione sugli inviti non riuscita, riprova.',
  )
}

export async function approveInviteRequest(requestId: string): Promise<ActionResult> {
  return issueInvite((adminId) => approveRequest(requestId, adminId), REQUEST_UNAVAILABLE)
}

export async function rejectInviteRequest(requestId: string): Promise<ActionResult> {
  return runAction('administrator', async () => settled(found(await rejectRequest(requestId)), { unavailable: REQUEST_UNAVAILABLE }))
}

export async function sendDirectInvite(formData: FormData): Promise<ActionResult> {
  return keepValues(
    formData,
    issueInvite((adminId) => inviteByEmail(field(formData, 'email'), adminId)),
  )
}

export async function resendInviteAction(inviteId: string): Promise<ActionResult> {
  return issueInvite((adminId) => resendInvite(inviteId, adminId))
}

export async function revokeInviteAction(inviteId: string): Promise<ActionResult> {
  return runAction('administrator', async () =>
    settled(found(await revokeInvite(inviteId)), { unavailable: 'Invito non trovato, già usato o già revocato.' }),
  )
}

export async function changeAccess(userId: string, action: MemberAction): Promise<ActionResult> {
  return runAction('administrator', async () => settled(await changeMemberAccess(userId, action), ACCESS_FAILURES))
}
