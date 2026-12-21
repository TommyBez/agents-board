'use server'

import { refresh } from 'next/cache'

import type { ActionResult } from '@/lib/action-result'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { runAction } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'

import type { TaskFields } from './labels'
import { isTaskRoot } from './policy'
import type { TaskRoot } from './policy'
import * as web from './web'

const changeTask = async (id: string, change: (root: TaskRoot, member: SessionMember) => Promise<ActionResult>): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const root = await readableRoot(id, await channelAccess(pool, member.userId, INTERNAL_SCOPE))
    if (!root || !isTaskRoot(root)) {
      return { ok: false, error: 'Task non trovato.' }
    }
    const result = await change(root, member)
    if (result.ok) {
      refresh()
    }
    return result
  })

export const planTasks = async (input: web.PlanInput): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const result = await web.planTasks(input, member)
    if (result.ok) {
      refresh()
    }
    return result
  })

export const convertToTask = async (input: { id: string; assignee: string | null }): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const result = await web.convertToTask(input, member)
    if (result.ok) {
      refresh()
    }
    return result
  })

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
