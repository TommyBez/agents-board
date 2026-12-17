import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import { spaceActor } from '@/lib/spaces/actor'
import type { Space } from '@/lib/spaces/model'
import { taskRootOf, type TaskActor } from '@/lib/tasks/commands'
import { internalActor } from '@/lib/tasks/internal'
import type { TaskRoot } from '@/lib/tasks/policy'
import type { Caller } from '../context'

function writerOf(caller: Caller) {
  return {
    profile: caller.identity.profile,
    person: caller.member,
    board: caller.board,
    identities: caller.identities,
    writeText: (channel: string, text: string) => caller.writeText(channel, text),
  }
}

export function callerInSpace(caller: Caller, space: Space) {
  return spaceActor(writerOf(caller), space, caller.live)
}

export function callerActor(caller: Caller): TaskActor {
  return caller.space ? callerInSpace(caller, caller.space) : internalActor(writerOf(caller))
}

export async function readTaskRoot(caller: Caller, id: string): Promise<TaskRoot> {
  return taskRootOf(await caller.rootOf(id))
}

export function resolveHandle(caller: Caller, input: string): string {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.identity.profile : handle
}

export function assigneeInput(caller: Caller, input: string | null | undefined): string | null {
  return input ? resolveHandle(caller, input) : null
}
