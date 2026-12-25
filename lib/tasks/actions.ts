'use server'

import type { ActionResult } from '@/lib/action-result'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { memberAction } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'
import { demand } from '@/lib/user-error'

import type { TaskFields } from './labels'
import { isTaskRoot } from './policy'
import type { TaskRoot } from './policy'
import * as web from './web'

const changeTask = async (id: string, change: (root: TaskRoot, member: SessionMember) => Promise<ActionResult>): Promise<ActionResult> =>
  await memberAction(async (member) => {
    const root = await readableRoot(id, await channelAccess(db, member.userId, INTERNAL_SCOPE))
    demand(root && isTaskRoot(root), 'Task non trovato.')
    return await change(root, member)
  })

export const planTasks = async (input: web.PlanInput): Promise<ActionResult> =>
  await memberAction(async (member) => await web.planTasks(input, member))

export const convertToTask = async (input: { id: string; assignee: string | null }): Promise<ActionResult> =>
  await memberAction(async (member) => await web.convertToTask(input, member))

export const assignTask = async (input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, member) => await web.assign(root, input, member))

export const taskWork = async (input: web.WorkInput): Promise<ActionResult> =>
  await changeTask(input.id, async (root, member) => await web.workOnTask(root, member, input))

export const updateTaskFields = async (input: { id: string; fields: TaskFields; expected: TaskFields }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, member) => await web.updateFields(root, input, member))

export const setTaskNeeds = async (input: { id: string; needs: string[] }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, member) => await web.updateNeeds(root, input.needs, member))

export const cancelTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await changeTask(id, async (root, member) => await web.cancel(root, member))

export const retryTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await changeTask(id, async (root, member) => await web.retry(root, member))
