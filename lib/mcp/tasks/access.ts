import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/policy'

import type { Caller } from '../context'
import { taskView } from '../views'

export const readTaskRoot = async (caller: Caller, id: string): Promise<TaskRoot> => taskRootOf(await caller.rootOf(id))

export const freshTask = async (caller: Caller, id: string) => await taskView(caller, await readTaskRoot(caller, id))

export const changeTask = async (caller: Caller, id: string, change: (root: TaskRoot) => Promise<unknown>) => {
  await change(await readTaskRoot(caller, id))
  return { task: await freshTask(caller, id) }
}

const resolveHandle = (caller: Caller, input: string): string => {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.profile : handle
}

export const assigneeInput = (caller: Caller, input: string | null | undefined): string | null =>
  input === undefined || input === null || input === '' ? null : resolveHandle(caller, input)
