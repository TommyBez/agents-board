'use server'

import { team } from '@/lib/board'
import { asMember, taskFailure, type ActionResult } from '@/lib/board/action'
import { actorHandle } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { DEV_PROFILE } from '@/lib/agents'
import { devActor } from '@/lib/dev-agent/authority'
import { notifyTaskCompleted, startDevTask } from '@/lib/dev-agent/dispatch'
import { personId } from '@/lib/accounts/membership'
import { withExactMentions } from '@/lib/people'
import type { SessionMember } from '@/lib/session'
import { assignToDev, cancelOwnedTask, reassignTask, releaseDevReservation, retryTaskWork } from './commands'
import { ASSIGNEE_LABEL, canAssign, canRetry, isDevTask, isTaskRoot, mayManageTask, taskAssignee, type TaskRoot } from './policy'

const DEV_TASK_CREATOR_ONLY = { ok: false, error: 'Dev può lavorare solo sui task che hai creato tu.' } as const
const DEV_TASK_ADMIN_ONLY = "Solo l'amministratore può gestire i task di Dev."

async function assigneeError(assignee: string | null, member: SessionMember): Promise<string | null> {
  if (!assignee) return null
  if (assignee === DEV_PROFILE) return member.isAdmin ? null : DEV_TASK_ADMIN_ONLY
  return (await personId(assignee)) ? null : 'Assegnatario non valido.'
}

function changeTask(id: string, change: (member: SessionMember, root: TaskRoot) => Promise<ActionResult>): Promise<ActionResult> {
  return asMember(async (member) => {
    const root = await readableRoot(id, member.userId)
    if (!root || !isTaskRoot(root)) return { ok: false, error: 'Task non trovato.' }
    if (!mayManageTask(member, root)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
    return change(member, root)
  })
}

export async function createTask(input: { channel: string; text: string; assignee: string | null; needs: string[] }): Promise<ActionResult> {
  return asMember(async (member) => {
    const { channel, assignee } = input
    const text = input.text.trim()
    if (!text || text.length > MAX_TASK_TEXT) return { ok: false, error: `Il task deve avere tra 1 e ${MAX_TASK_TEXT} caratteri.` }
    if (!CHANNEL_PATTERN.test(channel) || !isReadable(await channelVisibility(pool, channel, member.userId))) {
      return { ok: false, error: 'Canale non trovato.' }
    }
    const error = await assigneeError(assignee, member)
    if (error) return { ok: false, error }
    const needs = [...new Set(input.needs)].slice(0, 5)
    for (const id of needs) {
      const dependency = await readableRoot(id, member.userId)
      if (!dependency?.task || dependency.channel !== channel) return { ok: false, error: 'Dipendenza non valida.' }
    }

    const forDev = assignee === DEV_PROFILE
    const me = team.as(member.handle)
    const { task } = await me.tasks.create(channel, {
      text: await withExactMentions(text, member, channel),
      needs,
      labels: assignee ? { [ASSIGNEE_LABEL]: assignee } : undefined,
      ...(forDev ? { for: devActor(await boardPrincipal(me)) } : {}),
    })
    if (forDev) {
      try {
        await startDevTask(member.userId, task, 'assign')
      } catch (error) {
        console.error('[bacheca] could not authorize the created task for Dev:', error)
        return { ok: true, id: task.id, warning: 'Task creato. Per avviare Dev, premi «Riprova» sul task appena è pronto.' }
      }
    }
    return { ok: true, id: task.id }
  }, 'Scegli un nome prima.')
}

export async function assignTask({ id, assignee }: { id: string; assignee: string | null }): Promise<ActionResult> {
  return changeTask(id, async (member, root) => {
    if (!canAssign(root.task.state)) return taskFailure(root.task.state === 'claimed' ? 'task_claimed' : 'task_finished')
    const error = await assigneeError(assignee, member)
    if (error) return { ok: false, error }
    if (assignee === DEV_PROFILE) {
      if (!(await assignToDev(root, member, 'assign'))) return DEV_TASK_CREATOR_ONLY
    } else {
      await reassignTask(team.as(member.handle), root, assignee, member.handle)
    }
    return { ok: true }
  })
}

export async function completeTask(input: { id: string; result: string }): Promise<ActionResult> {
  return changeTask(input.id, async (member, root) => {
    const result = input.result.trim().slice(0, MAX_TASK_RESULT)
    const { state } = root.task
    if (state === 'claimed' || state === 'waiting' || state === 'blocked') return taskFailure(`task_${state}`)
    if (state !== 'ready') return taskFailure('task_finished')
    if (isDevTask(root)) await releaseDevReservation(root, `Completato a mano da @${member.handle}.`)
    const claim = await team.as(member.handle).tasks.claim(root.id, { lease: 60 })
    await claim.complete(result || `Fatto da @${member.handle}.`)
    notifyTaskCompleted(root.channel)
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
