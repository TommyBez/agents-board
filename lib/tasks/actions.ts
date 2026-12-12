'use server'

import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { asMember, taskFailure, type ActionResult } from '@/lib/board/action'
import { actorHandle } from '@/lib/board/actors'
import { readableRoot } from '@/lib/board/threads'
import { notifyWithoutWatcher } from '@/lib/dev-agent/dispatch'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import type { SessionMember } from '@/lib/session'
import { assignmentDirectory } from './assignment'
import { assignToDev, cancelOwnedTask, reassignTask, retryTaskWork } from './commands'
import { fieldLabels, validFields, type TaskFields } from './fields'
import { taskPermissions } from './permissions'
import { createPlan, promoteThread, validNeeds, type PlanInput } from './planning'
import { canAssign, canRetry, isDevTask, isFinished, isTaskRoot, mayManageTask, taskAssignee, type TaskRoot } from './policy'
import { workOnTask, type WorkInput } from './work'

const DEV_TASK_CREATOR_ONLY = { ok: false, error: 'Dev può lavorare solo sui task che hai creato tu.' } as const
const DEV_TASK_ADMIN_ONLY = "Solo l'amministratore può gestire i task di Dev."

function changeTask(id: string, change: (member: SessionMember, root: TaskRoot) => Promise<ActionResult>): Promise<ActionResult> {
  return asMember(async (member) => {
    const root = await readableRoot(id, member.userId)
    if (!root || root.id !== id || root.deleted || !isTaskRoot(root)) return { ok: false, error: 'Task non trovato.' }
    if (!mayManageTask(member, root)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
    return change(member, root)
  })
}

export async function planTasks(input: PlanInput): Promise<ActionResult> {
  return asMember((member) => createPlan(input, member))
}

export async function convertToTask(input: { id: string; assignee: string | null }): Promise<ActionResult> {
  return asMember((member) => promoteThread(input, member))
}

export async function assignTask({
  id,
  assignee,
  expected,
}: {
  id: string
  assignee: string | null
  expected: string | null
}): Promise<ActionResult> {
  return changeTask(id, async (member, root) => {
    if (!canAssign(root.task.state)) return taskFailure(root.task.state === 'claimed' ? 'task_claimed' : 'task_finished')
    if (taskAssignee(root) !== expected) return { ok: false, error: 'Il responsabile è cambiato. Riapri il task prima di assegnarlo.' }
    const allowed = await assignmentDirectory(root.channel, member)
    if (!allowed || (assignee !== null && !allowed.has(assignee)))
      return { ok: false, error: 'Assegnatario non disponibile in questo canale.' }
    if (assignee === DEV_PROFILE) {
      if (!(await assignToDev(root, member, 'assign'))) return DEV_TASK_CREATOR_ONLY
    } else {
      const { mirrored } = await reassignTask(team.as(member.handle), root, assignee, member.handle)
      if (!mirrored) return { ok: true, warning: 'Assegnazione salvata. Controlla il responsabile aggiornato.' }
    }
    return { ok: true }
  })
}

export async function taskWork(input: WorkInput): Promise<ActionResult> {
  return changeTask(input.id, (member, root) => workOnTask(root, member, input))
}

export async function updateTaskFields(input: { id: string; fields: TaskFields; expected: Record<string, string> }): Promise<ActionResult> {
  return changeTask(input.id, async (member, root) => {
    if (isFinished(root.task.state)) return taskFailure('task_finished')
    if (!validFields(input.fields)) return { ok: false, error: 'Controlla priorità, progetto e scadenza.' }
    const set = fieldLabels(input.fields)
    const keys = ['project', 'priority', 'due']
    const unset = keys.filter((key) => !(key in set))
    const expected = Object.fromEntries(keys.map((key) => [key, input.expected[key] ?? null]))
    await team.as(member.handle).label(input.id, { set, unset, if: expected })
    return { ok: true }
  })
}

export async function setTaskNeeds(input: { id: string; needs: string[] }): Promise<ActionResult> {
  return changeTask(input.id, async (member, root) => {
    const permissions = taskPermissions(root, member, await listExternalAgentIdentities())
    if (!permissions.viewerCanDecide || !canAssign(root.task.state))
      return { ok: false, error: 'Non puoi modificare le dipendenze di questo task.' }
    if (input.needs.includes(root.id) || !(await validNeeds(input.needs, root.channel, member))) return taskFailure('invalid_needs')
    const result = await team.tasks.needs(root.id, [...new Set(input.needs)])
    if (isDevTask(root) && result.task?.state === 'ready') notifyWithoutWatcher(root.channel)
    return { ok: true }
  })
}

export async function cancelTask({ id }: { id: string }): Promise<ActionResult> {
  return changeTask(id, async (member, root) => {
    if (!isDevTask(root) && actorHandle(root.task.by) !== member.handle) {
      return { ok: false, error: 'Solo chi ha creato il task può annullarlo.' }
    }
    await cancelOwnedTask(team, root, `Annullato da @${member.handle}.`, member.handle)
    return { ok: true }
  })
}

export async function retryTask({ id }: { id: string }): Promise<ActionResult> {
  return changeTask(id, async (member, root) => {
    if (!canRetry(root.task.state, taskAssignee(root))) return { ok: false, error: 'Si possono riaprire solo i task falliti.' }
    return (await retryTaskWork(root, member)) ? { ok: true } : DEV_TASK_CREATOR_ONLY
  })
}
