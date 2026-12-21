'use server'

import { HONEYPOT } from '@/lib/accounts/invite-limits'
import { requestInvite } from '@/lib/accounts/invite-requests'
import { rateLimited } from '@/lib/accounts/rate-limit'
import { requestAdminAccess } from '@/lib/accounts/workspace-invitations'
import { keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import { attemptAction } from '@/lib/run-action'

const REQUEST_ERRORS = {
  busy: 'Stiamo ricevendo molte richieste. Riprova più tardi.',
  invalid_email: 'Inserisci un indirizzo email valido.',
}

export const submitInviteRequest = async (formData: FormData): Promise<ActionResult> =>
  await keepValues(
    formData,
    attemptAction(async () => {
      if (field(formData, HONEYPOT)) {
        return { ok: true }
      }
      if (await rateLimited('inviteRequest')) {
        return { ok: false, error: 'Troppe richieste in poco tempo. Riprova tra qualche minuto.' }
      }
      const outcome = await requestInvite({ email: field(formData, 'email'), name: field(formData, 'name'), note: field(formData, 'note') })
      return outcome.ok ? outcome : { ok: false, error: REQUEST_ERRORS[outcome.reason] }
    })
  )

export const requestAdminAccessAction = async (formData: FormData): Promise<ActionResult> => {
  await attemptAction(async () => {
    if (!field(formData, HONEYPOT) && !(await rateLimited('adminAccess'))) {
      await requestAdminAccess()
    }
    return { ok: true }
  })
  return { ok: true }
}
