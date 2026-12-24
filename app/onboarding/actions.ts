'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { readAuthorization } from '@/lib/accounts/authorization'
import type { PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { HANDLE_PROBLEMS, normalizeHandle } from '@/lib/accounts/handles'
import { handleIssue, readAccount } from '@/lib/accounts/membership'
import { parseName } from '@/lib/accounts/profile'
import { onboard } from '@/lib/accounts/profiles'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { runAfterResponse } from '@/lib/after-response'
import { ensureBoardActor } from '@/lib/bootstrap'
import { db } from '@/lib/db'
import { field } from '@/lib/form-data'
import { followHome } from '@/lib/inbox/board'
import { runAction } from '@/lib/run-action'
import { spacesOf } from '@/lib/spaces/membership'
import { spaceReturn } from '@/lib/spaces/return'
import { agentSettingsPath } from '@/lib/spaces/routes'

export const completeOnboarding = async (params: PageParams, formData: FormData): Promise<ActionResult> =>
  await keepValues(
    formData,
    runAction('account', async (me) => {
      if (!me.onboarded) {
        const name = parseName(formData)
        if (!name.ok) {
          return name
        }
        const handle = normalizeHandle(field(formData, 'handle'))
        const issue = await handleIssue(handle)
        if (issue) {
          return { ok: false, error: HANDLE_PROBLEMS[issue] }
        }
        if (me.internal) {
          await ensureBoardActor(handle)
        }
        if (!(await onboard(me.userId, handle, name.value))) {
          return { ok: false, error: HANDLE_PROBLEMS.taken }
        }
        const joined = await spacesOf(db, me.userId)
        runAfterResponse(
          Promise.all(
            joined.map(async ({ path }) => {
              await followHome(handle, path)
            })
          )
        )
      }
      revalidatePath('/', 'layout')
      const authorization = await readAuthorization(params)
      if (authorization.state === 'valid') {
        return { ok: true }
      }
      const target = authorization.state === 'absent' ? spaceReturn(params) : null
      if (field(formData, 'next') === 'agent') {
        redirect(target ? agentSettingsPath(target.space) : ACCOUNT_PATHS.agents)
      }
      const account = await readAccount(me.userId)
      const { href } = await nextStep(account?.member ?? null, { target })
      return redirect(href)
    })
  )
