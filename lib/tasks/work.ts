import 'server-only'
import { createHmac } from 'node:crypto'
import { team } from '@/lib/board'
import type { ActionResult } from '@/lib/board/action'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { notifyWithoutWatcher } from '@/lib/dev-agent/dispatch'
import { withExactMentions } from '@/lib/people'
import { listExternalAgentIdentities } from '@/lib/mcp/directory'
import { releaseDevReservation } from './commands'
import { ownerQuestion, postQuestion, replyAndUnblock } from './decisions'
import { taskPermissions, type TaskViewer } from './permissions'
import { isDevTask, type TaskRoot } from './policy'

export type WorkAction =
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; askOwner?: boolean }
  | { action: 'answer'; text: string; question: string; clientId: string }

export type WorkInput = WorkAction & { id: string; epoch: number }

function proof(viewer: TaskViewer, taskId: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set')
  return createHmac('sha256', secret).update(`bacheca-web-claim\n${viewer.userId}\n${taskId}`).digest('base64url')
}

const STALE = { ok: false, error: 'Il task è cambiato. Controlla chi lo ha in carico e riprova.' } as const
const LEASE = 300

export async function workOnTask(root: TaskRoot, member: TaskViewer, input: WorkInput): Promise<ActionResult> {
  const identities = await listExternalAgentIdentities()
  const permissions = taskPermissions(root, member, identities)
  if (!permissions.viewerMayManage || root.task.epoch !== input.epoch || input.id !== root.id) return STALE
  const me = team.as(member.handle)
  const token = proof(member, root.id)
  const held = me.tasks.held(root.id, { token, epoch: input.epoch })
  switch (input.action) {
    case 'claim':
      if (!permissions.viewerMayClaim || root.task.state !== 'ready') return STALE
      await me.tasks.claim(root.id, { lease: LEASE, token })
      break
    case 'renew':
    case 'release':
      if (!permissions.viewerOwnsClaim) return STALE
      if (input.action === 'renew') await held.renew(LEASE)
      else await held.release()
      break
    case 'block': {
      const reason = input.text.trim()
      if (!reason || reason.length > MAX_TASK_RESULT) return { ok: false, error: 'Indica cosa serve per procedere.' }
      const question = input.askOwner ? await ownerQuestion(root, reason, member, identities) : null
      if (input.askOwner && !question) return { ok: false, error: 'Il responsabile non è più disponibile in questo canale.' }
      if (permissions.viewerOwnsClaim) await held.block(reason, { kind: 'needs_input' })
      else if (permissions.viewerCanDecide && !isDevTask(root)) await team.tasks.block(root.id, reason, { kind: 'needs_input' })
      else return STALE
      if (question && !(await postQuestion(me, root, question)).resolved) {
        return { ok: true, warning: 'Task bloccato. Avviso non confermato, controlla la conversazione.' }
      }
      break
    }
    case 'answer': {
      if (!permissions.viewerCanDecide || isDevTask(root) || root.task.state !== 'blocked' || root.task.blocked?.reason !== input.question)
        return STALE
      const answer = input.text.trim()
      if (!answer || answer.length > MAX_TASK_RESULT || !/^[\w-]{8,64}$/.test(input.clientId))
        return { ok: false, error: 'Controlla la risposta.' }
      const id = createHmac('sha256', token).update(input.clientId).digest('hex').slice(0, 32)
      const { outcome } = await replyAndUnblock(me, team, root, { id, text: await withExactMentions(answer, member, root.channel) })
      if (outcome === 'changed')
        return { ok: true, warning: 'Risposta inviata. Il task è cambiato, verifica lo stato prima di sbloccarlo.' }
      if (outcome !== 'unblocked') return { ok: true, warning: 'Risposta inviata. Verifica lo stato del task e, se necessario, sbloccalo.' }
      break
    }
    case 'unblock':
      // Dev resumes only through an authorized reply in its own thread.
      if (!permissions.viewerCanDecide || isDevTask(root) || root.task.state !== 'blocked') return STALE
      await team.tasks.unblock(root.id)
      break
    case 'complete': {
      const result = input.text.trim() || `Fatto da @${member.handle}.`
      if (result.length > MAX_TASK_RESULT) return { ok: false, error: 'Accorcia il risultato.' }
      if (permissions.viewerOwnsClaim) await held.complete(result)
      else {
        if (root.task.state !== 'ready' || (!permissions.viewerMayClaim && !isDevTask(root))) return STALE
        if (isDevTask(root)) await releaseDevReservation(root, `Completato a mano da @${member.handle}.`)
        const claim = await me.tasks.claim(root.id, { lease: 60, token })
        await claim.complete(result)
      }
      notifyWithoutWatcher(root.channel)
      break
    }
    default:
      return STALE
  }
  return { ok: true }
}
