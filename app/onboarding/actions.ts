'use server'

import type { ActionResult } from '@/lib/action-result'
import { normalizeHandle, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { handleIssue } from '@/lib/accounts/membership'
import { parseName } from '@/lib/accounts/profile'
import { onboard } from '@/lib/accounts/profiles'
import { ensureBoardActor } from '@/lib/bootstrap'
import { field } from '@/lib/form-data'
import { runAction } from '@/lib/run-action'

const HANDLE_PROBLEMS = {
  taken: 'Questo identificativo è già in uso. Scegline un altro.',
  reserved: 'Questo nome è riservato.',
  invalid: PERSON_HANDLE_RULES,
}

export async function checkHandle(raw: string): Promise<ActionResult> {
  return runAction(
    'account',
    async () => {
      const handle = normalizeHandle(raw)
      const issue = await handleIssue(handle)
      return issue ? { ok: false, error: HANDLE_PROBLEMS[issue] } : { ok: true, notice: `@${handle} è disponibile.` }
    },
    'Impossibile verificare ora la disponibilità.',
  )
}

export async function completeOnboarding(formData: FormData): Promise<ActionResult> {
  return runAction('account', async (me) => {
    if (me.onboarded) return { ok: true }
    const name = parseName(formData)
    if (!name.ok) return name
    const handle = normalizeHandle(field(formData, 'handle'))
    const issue = await handleIssue(handle)
    if (issue) return { ok: false, error: HANDLE_PROBLEMS[issue] }
    if (me.internal) await ensureBoardActor(handle)
    return (await onboard(me.userId, handle, name.value)) ? { ok: true } : { ok: false, error: HANDLE_PROBLEMS.taken }
  })
}
