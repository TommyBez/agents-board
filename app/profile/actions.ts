'use server'

import { refresh } from 'next/cache'

import { updateProfile } from '@/lib/accounts/membership'
import { parseProfile } from '@/lib/accounts/profile'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'

export const saveProfile = async (formData: FormData): Promise<ActionResult> =>
  await runAction('onboarded', async (me) => {
    await updateProfile(me.userId, parseProfile(formData))
    refresh()
    return { ok: true }
  })
