import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import { spaceActor } from '@/lib/spaces/actor'
import type { Space } from '@/lib/spaces/model'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskActor } from '@/lib/tasks/commands'
import { internalActor } from '@/lib/tasks/internal'
import type { TaskRoot } from '@/lib/tasks/policy'

import type { Caller } from '../context'

const writerOf = (caller: Caller) => ({
  profile: caller.identity.profile,
  person: caller.member,
  board: caller.board,
  identities: caller.identities,
  writeText: async (channel: string, text: string) => await caller.writeText(channel, text),
})

export const callerInSpace = (caller: Caller, space: Space) => spaceActor(writerOf(caller), space, caller.live)

export const callerActor = (caller: Caller): TaskActor =>
  caller.space ? callerInSpace(caller, caller.space) : internalActor(writerOf(caller), caller.live)

export const readTaskRoot = async (caller: Caller, id: string): Promise<TaskRoot> => taskRootOf(await caller.rootOf(id))

export const resolveHandle = (caller: Caller, input: string): string => {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.identity.profile : handle
}

export const assigneeInput = (caller: Caller, input: string | null | undefined): string | null =>
  input === undefined || input === null || input === '' ? null : resolveHandle(caller, input)
