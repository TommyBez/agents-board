'use server'

import { HONEYPOT } from '@/lib/accounts/invite-limits'
import { requestInvite } from '@/lib/accounts/invite-requests'
import { rateLimited } from '@/lib/accounts/rate-limit'
import { requestAdminAccess } from '@/lib/accounts/workspace-invitations'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import { attemptAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

export const submitInviteRequest = async (formData: FormData): Promise<ActionResult> =>
  await attemptAction(async () => {
    if (!field(formData, HONEYPOT)) {
      demand(!(await rateLimited('inviteRequest')), 'Troppe richieste in poco tempo. Riprova tra qualche minuto.')
      await requestInvite({ email: field(formData, 'email'), name: field(formData, 'name'), note: field(formData, 'note') })
    }
    return { ok: true }
  })

export const requestAdminAccessAction = async (formData: FormData): Promise<ActionResult> => {
  await attemptAction(async () => {
    if (!field(formData, HONEYPOT) && !(await rateLimited('adminAccess'))) {
      await requestAdminAccess()
    }
    return { ok: true }
  })
  return { ok: true }
}
