'use server'

import { eq } from 'drizzle-orm'
import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { applyMemberAction, type MemberAction } from '@/lib/accounts/member-access'
import { suspended } from '@/lib/accounts/membership'
import { isAdministrator } from '@/lib/accounts/status'
import { setSuspended } from '@/lib/auth'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { approveRequest, inviteByEmail, rejectRequest, resendInvite, revokeInvite, type InviteFailure, type Outcome } from '@/lib/invites'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { getSessionMember } from '@/lib/session'
import { MEMBER_ACTION_BUTTONS } from '@/components/admin/member-actions'

const INVITE_ERROR = 'Operazione sugli inviti non riuscita, riprova.'
const REQUEST_UNAVAILABLE = 'Richiesta non trovata o già gestita.'

const INVITE_FAILURES: Record<InviteFailure, Exclude<AccountResult, { ok: true }>> = {
  invalid_email: { ok: false, error: 'Indirizzo email non valido.' },
  account_exists: { ok: false, error: 'Esiste già un account con questo indirizzo email.' },
  request_unavailable: { ok: false, error: REQUEST_UNAVAILABLE },
  invite_unavailable: { ok: false, error: 'Invito non trovato o già usato.' },
  concurrent_invite: { ok: false, error: 'Un altro invito per questo indirizzo è appena stato creato. Ricarica la pagina.', refresh: true },
  not_sent: { ok: false, error: 'Invito creato, ma l’email non è partita. Riprova con «Invia di nuovo» nella lista degli inviti.', refresh: true },
}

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

function inviteResult(outcome: Outcome<InviteFailure>): AccountResult {
  return outcome.ok ? outcome : INVITE_FAILURES[outcome.reason]
}

export async function approveInviteRequest(requestId: string) {
  return asAdmin(async (adminId) => inviteResult(await approveRequest(requestId, adminId)), INVITE_ERROR)
}

export async function rejectInviteRequest(requestId: string) {
  return asAdmin(async (adminId) => ((await rejectRequest(requestId, adminId)) ? { ok: true } : { ok: false, error: REQUEST_UNAVAILABLE }))
}

export async function sendDirectInvite(formData: FormData) {
  return asAdmin(async (adminId) => inviteResult(await inviteByEmail(field(formData, 'email'), adminId)), INVITE_ERROR)
}

export async function resendInviteAction(inviteId: string) {
  return asAdmin(async (adminId) => inviteResult(await resendInvite(inviteId, adminId)), INVITE_ERROR)
}

export async function revokeInviteAction(inviteId: string) {
  return asAdmin(async () => ((await revokeInvite(inviteId)) ? { ok: true } : { ok: false, error: 'Invito non trovato, già usato o già revocato.' }))
}

export async function changeMemberAccess(userId: string, action: MemberAction) {
  return asAdmin(async (adminId) => {
    if (typeof userId !== 'string' || !userId) return { ok: false, error: 'Utente non trovato.' }
    if (userId === adminId) return { ok: false, error: 'Non puoi sospendere il tuo account.' }
    const [target] = await db.select({ email: user.email, emailVerified: user.emailVerified, suspended }).from(user).where(eq(user.id, userId)).limit(1)
    if (!target) return { ok: false, error: 'Utente non trovato.' }
    if (isAdministrator(target)) return { ok: false, error: 'Non puoi sospendere un amministratore.' }
    const outcome = await applyMemberAction(target.suspended, action, {
      suspend: () => setSuspended(userId, true),
      revoke: () => revokeAgentAccess({ userId }),
      reactivate: () => setSuspended(userId, false),
    })
    if (outcome.ok) return outcome
    if (outcome.reason === 'unavailable') return { ok: false, error: 'Operazione non disponibile per questo account.', refresh: true }
    return {
      ok: false,
      refresh: true,
      error: `L’account resta sospeso. La revoca degli accessi degli agenti non è riuscita. Premi «${MEMBER_ACTION_BUTTONS.revoke.label}» per riprovare.`,
    }
  })
}
