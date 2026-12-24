'use server'

import { refresh } from 'next/cache'

import type { ActionResult } from '@/lib/action-result'
import { readableRoot } from '@/lib/board/threads'
import { runInSpace } from '@/lib/run-action'
import { INTERNAL } from '@/lib/spaces/identity'
import type { SpaceSession } from '@/lib/spaces/session'

import type { TaskFields } from './labels'
import { isTaskRoot } from './policy'
import type { TaskRoot } from './policy'
import * as web from './web'

const changeTask = async (id: string, change: (root: TaskRoot, session: SpaceSession) => Promise<ActionResult>): Promise<ActionResult> =>
  await runInSpace(INTERNAL, async (session) => {
    const root = await readableRoot(id, session.access)
    if (!root || !isTaskRoot(root)) {
      return { ok: false, error: 'Task non trovato.' }
    }
    const result = await change(root, session)
    if (result.ok) {
      refresh()
    }
    return result
  })

export const planTasks = async (input: web.PlanInput): Promise<ActionResult> =>
  await runInSpace(INTERNAL, async (session) => {
    const result = await web.planTasks(input, session)
    if (result.ok) {
      refresh()
    }
    return result
  })

export const convertToTask = async (input: { id: string; assignee: string | null }): Promise<ActionResult> =>
  await runInSpace(INTERNAL, async (session) => {
    const result = await web.convertToTask(input, session)
    if (result.ok) {
      refresh()
    }
    return result
  })

export const assignTask = async (input: { id: string; assignee: string | null; expected: string | null }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, session) => await web.assign(root, input, session))

export const taskWork = async (input: web.WorkInput): Promise<ActionResult> =>
  await changeTask(input.id, async (root, session) => await web.workOnTask(root, session, input))

export const updateTaskFields = async (input: { id: string; fields: TaskFields; expected: TaskFields }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, session) => await web.updateFields(root, input, session))

export const setTaskNeeds = async (input: { id: string; needs: string[] }): Promise<ActionResult> =>
  await changeTask(input.id, async (root, session) => await web.updateNeeds(root, input.needs, session))

export const cancelTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await changeTask(id, async (root, session) => await web.cancel(root, session))

export const retryTask = async ({ id }: { id: string }): Promise<ActionResult> =>
  await changeTask(id, async (root, session) => await web.retry(root, session))
