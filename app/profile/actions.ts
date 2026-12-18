'use server'

import { refresh } from 'next/cache'
import { keepValues, type ActionResult } from '@/lib/action-result'
import { parseProfile } from '@/lib/accounts/profile'
import { updateProfile } from '@/lib/accounts/profiles'
import { runAction } from '@/lib/run-action'

export async function saveProfile(formData: FormData): Promise<ActionResult> {
  return keepValues(
    formData,
    runAction('onboarded', async (me) => {
      const parsed = parseProfile(formData)
      if (!parsed.ok) return parsed
      await updateProfile(me.userId, parsed.value)
      refresh()
      return { ok: true }
    }),
  )
}
