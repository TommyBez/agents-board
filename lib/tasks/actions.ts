'use server'

import { refresh } from 'next/cache'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'
import type { TaskFields } from './labels'
import { isTaskRoot, type TaskRoot } from './policy'
import * as web from './web'

function changeTask(id: string, change: (root: TaskRoot, member: SessionMember) => Promise<ActionResult>): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const root = await readableRoot(id, await channelAccess(pool, member.userId, INTERNAL_SCOPE))
    if (!root || !isTaskRoot(root)) return { ok: false, error: 'Task non trovato.' }
    const result = await change(root, member)
    if (result.ok) refresh()
    return result
  })
}

export async function planTasks(input: web.PlanInput): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const result = await web.planTasks(input, member)
    if (result.ok) refresh()
    return result
  })
}

export async function convertToTask(input: { id: string; assignee: string | null }): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const result = await web.convertToTask(input, member)
    if (result.ok) refresh()
    return result
  })
}

export async function assignTask(input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.assign(root, input, member))
}

export async function taskWork(input: web.WorkInput): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.workOnTask(root, member, input))
}

export async function updateTaskFields(input: { id: string; fields: TaskFields; expected: TaskFields }): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.updateFields(root, input, member))
}

export async function setTaskNeeds(input: { id: string; needs: string[] }): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.updateNeeds(root, input.needs, member))
}

export async function cancelTask({ id }: { id: string }): Promise<ActionResult> {
  return changeTask(id, (root, member) => web.cancel(root, member))
}

export async function retryTask({ id }: { id: string }): Promise<ActionResult> {
  return changeTask(id, (root, member) => web.retry(root, member))
}
