import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/policy'

import type { Caller } from '../context'

export const readTaskRoot = async (caller: Caller, id: string): Promise<TaskRoot> => taskRootOf(await caller.rootOf(id))

const resolveHandle = (caller: Caller, input: string): string => {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.profile : handle
}

export const assigneeInput = (caller: Caller, input: string | null | undefined): string | null =>
  input === undefined || input === null || input === '' ? null : resolveHandle(caller, input)
