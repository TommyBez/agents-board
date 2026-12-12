import 'server-only'
import type { MessageView } from '@vercel/board'
import { normalizeHandle } from '@/lib/accounts/handles'
import { assignmentDirectory } from '@/lib/tasks/assignment'
import { team } from '@/lib/board'
import { actorHandle } from '@/lib/board/actors'
import { isTaskRoot, mayManageTask, type TaskRoot } from '@/lib/tasks/policy'
import type { Caller } from '../context'
import { ToolError } from '../errors'

export function assertMayManageTask(caller: Caller, root: MessageView) {
  if (!mayManageTask(caller.member, root)) {
    throw new ToolError('dev_task', 'This task is assigned to the built-in dev agent: only the administrator can change it.')
  }
}

export async function readTaskRoot(caller: Caller, id: string): Promise<TaskRoot> {
  const root = await caller.rootOf(id)
  if (!isTaskRoot(root)) throw new ToolError('not_a_task', `Message ${id} is not a task: create_task can make a thread one.`)
  return root
}

export async function changeableTask(caller: Caller, id: string): Promise<TaskRoot> {
  const root = await readTaskRoot(caller, id)
  assertMayManageTask(caller, root)
  return root
}

export function taskOwner(caller: Caller, root: TaskRoot) {
  const by = actorHandle(root.task.by)
  if (by === caller.identity.profile) return 'identity'
  if (by === caller.member.handle) return 'person'
  return 'other'
}

export function ownerBoard(caller: Caller, root: TaskRoot) {
  const owner = taskOwner(caller, root)
  if (owner === 'identity') return caller.board
  if (owner === 'person' && caller.canWrite) return team
  throw new ToolError('task_not_owned', "Only the task's owner can do this: the identity that created it, or the person you act for if they created it.")
}

export function resolveAssignee(caller: Caller, input: string): string {
  const handle = normalizeHandle(input)
  return handle === 'me' ? caller.identity.profile : handle
}

export async function checkAssignee(caller: Caller, input: string | null | undefined, channel: string, directory?: Set<string> | null): Promise<string | null> {
  if (!input) return null
  const handle = resolveAssignee(caller, input)
  const allowed = directory ?? await assignmentDirectory(channel, { ...caller.member, isAdmin: false })
  if (allowed?.has(handle)) return handle
  throw new ToolError('invalid_assignee', `No active person or write-enabled external agent with handle "${handle}" in this channel (see list_people).`)
}

// A cross-channel dependency could reveal the ID to people who cannot see the other task.
export async function checkNeeds(caller: Caller, needs: string[], channel: string): Promise<string[]> {
  const unique = [...new Set(needs)]
  for (const id of unique) {
    const root = await readTaskRoot(caller, id)
    if (root.id !== id) throw new ToolError('invalid_needs', 'Pass the root id of the task, not a reply.')
    if (root.channel !== channel) throw new ToolError('invalid_needs', `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`)
  }
  return unique
}
