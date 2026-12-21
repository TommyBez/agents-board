'use server'

import { refresh } from 'next/cache'

import { parseProfile } from '@/lib/accounts/profile'
import { updateProfile } from '@/lib/accounts/profiles'
import { keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'

export const saveProfile = async (formData: FormData): Promise<ActionResult> =>
  await keepValues(
    formData,
    runAction('onboarded', async (me) => {
      const parsed = parseProfile(formData)
      if (!parsed.ok) {
        return parsed
      }
      await updateProfile(me.userId, parsed.value)
      refresh()
      return { ok: true }
    })
  )
