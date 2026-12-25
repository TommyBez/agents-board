'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { readAuthorization } from '@/lib/accounts/authorization'
import type { PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { normalizeHandle } from '@/lib/accounts/handles'
import { handleIssue, readAccount } from '@/lib/accounts/membership'
import { parseName } from '@/lib/accounts/profile'
import { onboard } from '@/lib/accounts/profiles'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { ActionResult } from '@/lib/action-result'
import { ensureBoardActor } from '@/lib/bootstrap'
import { field } from '@/lib/form-data'
import { runAction } from '@/lib/run-action'
import { spaceReturn } from '@/lib/spaces/routes'
import { UserError } from '@/lib/user-error'

export const completeOnboarding = async (params: PageParams, formData: FormData): Promise<ActionResult> =>
  await runAction('account', async (me) => {
    if (!me.onboarded) {
      const name = parseName(formData)
      const handle = normalizeHandle(field(formData, 'handle'))
      const issue = await handleIssue(handle)
      if (issue !== null) {
        throw new UserError(issue)
      }
      if (me.internal) {
        await ensureBoardActor(handle)
      }
      await onboard(me.userId, handle, name)
    }
    revalidatePath('/', 'layout')
    const authorization = await readAuthorization(params)
    if (authorization.state === 'valid') {
      return { ok: true }
    }
    if (field(formData, 'next') === 'agent') {
      redirect(ACCOUNT_PATHS.agents)
    }
    const target = authorization.state === 'absent' ? spaceReturn(params) : null
    const { href } = await nextStep(await readAccount(me.userId), { target })
    return redirect(href)
  })
