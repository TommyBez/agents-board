'use server'

import { ensureBoardActor } from '@/lib/bootstrap'
import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { normalizeHandle, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { handleIssue } from '@/lib/accounts/membership'
import { parseProfile } from '@/lib/accounts/profile'
import { onboard } from '@/lib/accounts/profiles'
import { getSessionUser } from '@/lib/session'

const HANDLE_TAKEN = 'Questo identificativo è già in uso. Scegline un altro.'

export async function checkHandle(raw: string): Promise<{ available: boolean; message: string }> {
  try {
    if (!(await getSessionUser())) return { available: false, message: 'Accedi per scegliere un identificativo.' }
    const handle = normalizeHandle(raw)
    const issue = await handleIssue(handle)
    if (issue === 'taken') return { available: false, message: HANDLE_TAKEN }
    if (issue) return { available: false, message: issue === 'reserved' ? 'Questo nome è riservato.' : PERSON_HANDLE_RULES }
    return { available: true, message: `@${handle} è disponibile.` }
  } catch (error) {
    console.error('[t-board] handle check failed:', error)
    return { available: false, message: 'Impossibile verificare ora la disponibilità.' }
  }
}

export async function completeOnboarding(formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    if (!me) return { ok: false, error: 'La sessione è scaduta. Accedi di nuovo.' }
    if (me.onboarded) return { ok: true }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const handle = normalizeHandle(field(formData, 'handle'))
    const issue = await handleIssue(handle)
    if (issue === 'taken') return { ok: false, error: HANDLE_TAKEN }
    if (issue) return { ok: false, error: `Identificativo non valido. ${PERSON_HANDLE_RULES} Alcuni nomi sono riservati.` }
    if (me.internal) await ensureBoardActor(handle)
    if (!(await onboard(me.userId, handle, parsed.value))) return { ok: false, error: HANDLE_TAKEN }
    return { ok: true }
  } catch (error) {
    console.error('[t-board] onboarding failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
