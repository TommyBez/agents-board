import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import type { TaskActor } from '@/lib/tasks/actor'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/permissions'

import type { Caller } from '../context'

export const callerActor = ({ space, member, identity, board, identities, live, writeText }: Caller): TaskActor => ({
  space,
  agents: new Set(),
  profile: identity.profile,
  person: member,
  board,
  identities,
  live,
  writeText,
})

export const readTaskRoot = async (caller: Caller, id: string): Promise<TaskRoot> => taskRootOf(await caller.rootOf(id))

export const resolveHandle = (caller: Caller, input: string): string => {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.identity.profile : handle
}

export const assigneeInput = (caller: Caller, input: string | null | undefined): string | null =>
  input === undefined || input === null || input === '' ? null : resolveHandle(caller, input)
