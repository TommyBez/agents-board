import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/policy'

import type { Caller } from '../context'
import { taskView } from '../views'

export const readTaskRoot = async (caller: Caller, id: string): Promise<TaskRoot> => taskRootOf(await caller.rootOf(id))

export const freshTask = async (caller: Caller, id: string) => await taskView(caller, await readTaskRoot(caller, id))

type Command<Input extends unknown[]> = (caller: Caller, root: TaskRoot, ...input: Input) => Promise<unknown>

export const changeTask = async <Input extends unknown[]>(caller: Caller, id: string, command: Command<Input>, ...input: Input) => {
  await command(caller, await readTaskRoot(caller, id), ...input)
  return { task: await freshTask(caller, id) }
}

export const assigneeInput = (caller: Caller, input: string | null | undefined): string | null => {
  if (input === undefined || input === null || input === '') {
    return null
  }
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.profile : handle
}
