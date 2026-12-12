'use server'

import { readableRoot } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { asMember, type ActionResult } from '@/lib/member-action'
import type { SessionMember } from '@/lib/session'
import type { TaskFields } from './labels'
import { isTaskRoot, type TaskRoot } from './policy'
import * as web from './web'

function changeTask(id: string, change: (root: TaskRoot, member: SessionMember) => Promise<ActionResult>): Promise<ActionResult> {
  return asMember(async (member) => {
    const root = await readableRoot(id, await channelAccess(pool, member.userId))
    if (!root || !isTaskRoot(root)) return { ok: false, error: 'Task non trovato.' }
    return change(root, member)
  })
}

export async function planTasks(input: web.PlanInput): Promise<ActionResult> {
  return asMember((member) => web.planTasks(input, member))
}

export async function convertToTask(input: { id: string; assignee: string | null }): Promise<ActionResult> {
  return asMember((member) => web.convertToTask(input, member))
}

export async function assignTask(input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.assign(root, input, member))
}

export async function taskWork(input: web.WorkInput): Promise<ActionResult> {
  return changeTask(input.id, (root, member) => web.workOnTask(root, member, input))
}

export async function updateTaskFields(input: { id: string; fields: TaskFields; expected: Record<string, string> }): Promise<ActionResult> {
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
