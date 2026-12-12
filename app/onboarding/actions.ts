'use server'

import { ensureBoardActor } from '@/lib/bootstrap'
import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { normalizeHandle, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { handleIssue } from '@/lib/accounts/membership'
import { parseProfile } from '@/lib/accounts/profile'
import { onboard } from '@/lib/accounts/profiles'
import { getSessionUser } from '@/lib/session'

const HANDLE_TAKEN = 'Questo handle è già in uso: scegline un altro.'

export async function checkHandle(raw: string): Promise<{ available: boolean; message: string }> {
  try {
    if (!(await getSessionUser())) return { available: false, message: 'Accedi per scegliere un handle.' }
    const handle = normalizeHandle(raw)
    const issue = await handleIssue(handle)
    if (issue === 'taken') return { available: false, message: 'Questo handle è già in uso.' }
    if (issue) return { available: false, message: issue === 'reserved' ? 'Questo nome è riservato.' : PERSON_HANDLE_RULES }
    return { available: true, message: `@${handle} è disponibile.` }
  } catch (error) {
    console.error('[bacheca] handle check failed:', error)
    return { available: false, message: 'Impossibile verificare ora la disponibilità.' }
  }
}

export async function completeOnboarding(formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    if (!me) return { ok: false, error: 'La sessione è scaduta. Accedi di nuovo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const handle = me.handle ?? normalizeHandle(field(formData, 'handle'))
    if (!me.handle) {
      const issue = await handleIssue(handle)
      if (issue === 'taken') return { ok: false, error: HANDLE_TAKEN }
      if (issue) return { ok: false, error: `Handle non valido. ${PERSON_HANDLE_RULES} Alcuni nomi sono riservati.` }
    }
    // Before the profile commits: a member must never be onboarded without a Board actor.
    await ensureBoardActor(handle)
    if (!(await onboard(me.userId, handle, parsed.value))) return { ok: false, error: HANDLE_TAKEN }
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] onboarding failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
