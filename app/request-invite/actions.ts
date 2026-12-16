'use server'

import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { HONEYPOT } from '@/lib/accounts/invite-request'
import { rateLimited } from '@/lib/accounts/rate-limit'
import { requestAdminAccess, requestInvite } from '@/lib/invites'

const REQUEST_ERRORS = {
  busy: 'Stiamo ricevendo molte richieste. Riprova più tardi.',
  invalid_email: 'Inserisci un indirizzo email valido.',
}

export async function submitInviteRequest(formData: FormData): Promise<AccountResult> {
  try {
    if (field(formData, HONEYPOT)) return { ok: true }
    if (await rateLimited('inviteRequest')) return { ok: false, error: 'Troppe richieste in poco tempo. Riprova tra qualche minuto.' }

    const outcome = await requestInvite({ email: field(formData, 'email'), name: field(formData, 'name'), note: field(formData, 'note') })
    return outcome.ok ? outcome : { ok: false, error: REQUEST_ERRORS[outcome.reason] }
  } catch (error) {
    console.error('[t-board] invite request failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

export async function requestAdminAccessAction(formData: FormData): Promise<AccountResult> {
  try {
    if (field(formData, HONEYPOT)) return { ok: true }
    if (await rateLimited('adminAccess')) return { ok: true }
    await requestAdminAccess()
  } catch (error) {
    console.error('[t-board] admin access request failed:', error instanceof Error ? error.message : error)
  }
  return { ok: true }
}
