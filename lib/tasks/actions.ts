'use server'

import type { ActionResult } from '@/lib/action-result'
import { readableRoot } from '@/lib/board/threads'
import { internalAccess } from '@/lib/channels/directory'
import { REFUSALS } from '@/lib/refusals'
import type { Wording } from '@/lib/refusals'
import { memberAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

import * as commands from './commands'
import type { TaskFields } from './labels'
import { isTaskRoot } from './policy'
import type { TaskRoot } from './policy'
import * as web from './web'

const onTask = async (
  id: string,
  change: (actor: commands.TaskActor, root: TaskRoot) => Promise<ActionResult>,
  wording?: Wording
): Promise<ActionResult> =>
  await memberAction(async (member) => {
    const root = await readableRoot(id, await internalAccess(member.userId))
    demand(isTaskRoot(root), 'Task non trovato.')
    return await change(web.memberActor(member), root)
  }, wording)

export const planTasks = async (input: web.PlanInput): Promise<ActionResult> =>
  await memberAction(async (member) => await web.planTasks(input, member), web.PLAN_WORDING)

export const convertToTask = async (input: { id: string; assignee: string | null }): Promise<ActionResult> =>
  await memberAction(async (member) => await web.convertToTask(input, member), web.CONVERSION_WORDING)

export const taskWork = async (input: web.WorkInput): Promise<ActionResult> =>
  await onTask(input.id, async (actor, root) => await web.workOnTask(actor, root, input), web.WORK_WORDING)

export const assignTask = async (input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> =>
  await onTask(input.id, async (actor, root) => await web.done(commands.assignTask(actor, root, input.assignee, input.expected)))

export const updateTaskFields = async (input: { id: string; fields: TaskFields; expected: TaskFields }): Promise<ActionResult> =>
  await onTask(input.id, async (actor, root) => await web.done(commands.setFields(actor, root, input.fields, input.expected)))

export const setTaskNeeds = async (input: { id: string; needs: string[] }): Promise<ActionResult> =>
  await onTask(input.id, async (actor, root) => await web.done(commands.setNeeds(actor, root, input.needs)), {
    ...web.worded('Non puoi modificare le dipendenze di questo task.', 'task_not_owned', 'task_claimed', 'task_finished'),
    ...web.worded(REFUSALS.invalid_needs, 'not_found', 'not_a_task'),
  })

export const cancelTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await onTask(id, async (actor, root) => await web.done(commands.cancelTask(actor, root, `Annullato da @${actor.person.handle}.`)), {
    task_not_owned: 'Solo chi ha creato il task può annullarlo.',
  })

export const retryTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await onTask(id, async (actor, root) => await web.done(commands.retryTask(actor, root)))
