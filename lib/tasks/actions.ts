'use server'

import { refresh } from 'next/cache'

import { formValues, keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { runAction, runInSpace } from '@/lib/run-action'
import { INTERNAL } from '@/lib/spaces/identity'

import { taskFor } from './actor'
import type { TaskActor } from './actor'
import type { TaskFields } from './labels'
import { isTaskRoot } from './permissions'
import type { TaskRoot } from './permissions'
import * as web from './web'

const refreshed = async (change: Promise<ActionResult>): Promise<ActionResult> => {
  const result = await change
  if (result.ok) {
    refresh()
  }
  return result
}

const changeTask = async (
  id: string,
  change: (actor: TaskActor, root: TaskRoot, reads: boolean) => Promise<ActionResult>
): Promise<ActionResult> =>
  await runAction('onboarded', async (me) => {
    const found = await taskFor(me, id)
    if (!found || !isTaskRoot(found.root)) {
      return { ok: false, error: 'Task non trovato.' }
    }
    return await refreshed(change(found.actor, found.root, found.reads))
  })

export const planTasks = async (input: web.PlanInput): Promise<ActionResult> =>
  await runInSpace(INTERNAL, async (session) => await refreshed(web.planTasks(input, session)))

export const convertToTask = async (input: { id: string; assignee: string | null; expected: string }): Promise<ActionResult> =>
  await runAction('onboarded', async (me) => {
    const found = await taskFor(me, input.id)
    if (found?.reads !== true) {
      return { ok: false, error: web.UNAVAILABLE }
    }
    return await refreshed(web.convertToTask(found.actor, found.root, input))
  })

export const assignTask = async (input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> =>
  await changeTask(input.id, async (actor, root, reads) => await web.assign(actor, root, input, reads))

export const taskWork = async (input: web.WorkInput): Promise<ActionResult> =>
  await changeTask(input.id, async (actor, root, reads) => await web.workOnTask(actor, root, input, reads))

export const updateTaskFields = async (input: { id: string; fields: TaskFields; expected: TaskFields }): Promise<ActionResult> =>
  await changeTask(input.id, async (actor, root) => await web.updateFields(actor, root, input))

export const setTaskNeeds = async (input: { id: string; needs: string[] }): Promise<ActionResult> =>
  await changeTask(input.id, async (actor, root) => await web.updateNeeds(actor, root, input.needs))

export const cancelTask = async ({ id }: { id: string }): Promise<ActionResult> => await changeTask(id, web.cancel)

export const retryTask = async ({ id }: { id: string }): Promise<ActionResult> => await changeTask(id, web.retry)

export const requestDecision = async (request: web.DecisionRequest, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    changeTask(request.id, async (actor, root) => await web.ask(actor, root, request, formValues(form)))
  )

export const withdrawDecision = async ({ id, epoch }: { id: string; epoch: number }): Promise<ActionResult> =>
  await changeTask(id, async (actor, root, reads) => await web.withdraw(actor, root, epoch, reads))

export const sendDecision = async (answer: web.DecisionAnswer, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    changeTask(answer.id, async (actor) => await web.decide(actor, answer, formValues(form)))
  )

export const retryDecisionDelivery = async ({ id, decision }: { id: string; decision: string }): Promise<ActionResult> =>
  await changeTask(id, async (actor) => await web.retryDelivery(actor, decision))
