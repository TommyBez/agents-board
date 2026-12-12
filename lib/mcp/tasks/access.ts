import 'server-only'
import { normalizeHandle } from '@/lib/accounts/handles'
import type { TaskActor } from '@/lib/tasks/commands'
import { taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/policy'
import type { Caller } from '../context'

/** The caller's identity as the task commands see it: an agent acting for its person. */
export function callerActor(caller: Caller): TaskActor {
  return {
    profile: caller.identity.profile,
    person: caller.member,
    board: caller.board,
    identities: caller.identities,
    writeText: (channel, text) => caller.writeText(channel, text),
  }
}

export async function readTaskRoot(caller: Caller, id: string): Promise<TaskRoot> {
  return taskRootOf(await caller.rootOf(id))
}

export function resolveAssignee(caller: Caller, input: string): string {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.identity.profile : handle
}

/** An optional assignee as a tool takes it: empty for none, "me" for the caller. */
export function assigneeInput(caller: Caller, input: string | null | undefined): string | null {
  return input ? resolveAssignee(caller, input) : null
}
