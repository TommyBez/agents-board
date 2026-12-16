'use server'

import { GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { parseProfile } from '@/lib/accounts/profile'
import { updateProfile } from '@/lib/accounts/profiles'
import { getSessionMember } from '@/lib/session'

export async function saveProfile(formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionMember()
    if (!me) return { ok: false, error: 'Completa prima il tuo profilo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    await updateProfile(me.userId, parsed.value)
    return { ok: true }
  } catch (error) {
    console.error('[t-board] profile save failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
