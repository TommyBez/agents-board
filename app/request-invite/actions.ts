'use server'

import { requestAdminAccess, requestInvite } from '@/lib/accounts/invitations'
import { HONEYPOT } from '@/lib/accounts/invite-limits'
import { rateLimited } from '@/lib/accounts/rate-limit'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import { attemptAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

export const submitInviteRequest = async (formData: FormData): Promise<ActionResult> =>
  await attemptAction(async () => {
    if (!field(formData, HONEYPOT)) {
      demand(!(await rateLimited('INVITE_REQUEST_RATE_LIMIT_ID')), 'Troppe richieste in poco tempo. Riprova tra qualche minuto.')
      await requestInvite({ email: field(formData, 'email'), name: field(formData, 'name'), note: field(formData, 'note') })
    }
    return { ok: true }
  })

export const requestAdminAccessAction = async (formData: FormData): Promise<ActionResult> => {
  await attemptAction(async () => {
    if (!field(formData, HONEYPOT) && !(await rateLimited('ADMIN_ACCESS_RATE_LIMIT_ID'))) {
      await requestAdminAccess()
    }
    return { ok: true }
  })
  return { ok: true }
}
