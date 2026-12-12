import 'server-only'
import type { Board } from '@vercel/board'
import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { DEV_PROFILE } from '@/lib/agents'
import { devActor, ownsTaskInstructions } from '@/lib/dev-agent/authority'
import { startDevTask, withdrawDevTask } from '@/lib/dev-agent/dispatch'
import { reservation } from './assignment'
import { ASSIGNEE_LABEL, isDevTask, type TaskRoot } from './policy'

type Member = { userId: string; handle: string; isAdmin: boolean }

export async function assignToDev(root: TaskRoot, admin: Member, reason: 'assign' | 'retry'): Promise<boolean> {
  if (!admin.isAdmin || !ownsTaskInstructions(root, await boardPrincipal(team), admin.handle)) return false
  const current = root.task.state === 'failed' ? await team.tasks.reopen(root.id) : root
  const actor = devActor(root.task.owner)
  const reserved = current.task?.for === actor ? current : await team.tasks.assign(root.id, actor)
  if (reserved.labels[ASSIGNEE_LABEL] !== DEV_PROFILE) {
    await team.as(admin.handle).label(root.id, { set: { [ASSIGNEE_LABEL]: DEV_PROFILE } })
  }
  await startDevTask(admin.userId, reserved, reason)
  return true
}

export async function releaseDevReservation(root: TaskRoot, note: string) {
  // Removing the native reservation does not revoke a lease Board already granted.
  if (root.task.for) await team.tasks.assign(root.id, null)
  await withdrawDevTask(root.id, note)
}

export async function reassignTask(board: Board, root: TaskRoot, assignee: string | null, by: string) {
  const actor = await reservation(board, assignee)
  const before = root.labels[ASSIGNEE_LABEL] ?? null
  const mirror = async () => {
    if (before === assignee) return
    await board.label(root.id, {
      ...(assignee ? { set: { [ASSIGNEE_LABEL]: assignee } } : { unset: [ASSIGNEE_LABEL] }),
      if: { [ASSIGNEE_LABEL]: before },
    })
  }
  // Clear a legacy route while the native reservation still protects the work.
  // Never leave an old label as the only assignee after unreserving a task.
  if (!actor) await mirror()
  if (root.task.for !== actor) await team.tasks.assign(root.id, actor)
  if (isDevTask(root)) await withdrawDevTask(root.id, `Riassegnato da @${by}.`)
  if (actor) {
    try {
      await mirror()
    } catch (error) {
      // Board has already routed the work. Do not retry an assignment over
      // someone else's subsequent change merely to repair a display label.
      console.error('[bacheca] could not mirror assignment:', error)
      return { mirrored: false }
    }
  }
  return { mirrored: true }
}

export async function cancelOwnedTask(owner: Board, root: TaskRoot, reason: string, by: string) {
  await owner.tasks.cancel(root.id, reason)
  if (isDevTask(root)) await withdrawDevTask(root.id, `Annullato da @${by}.`)
}

export async function retryTaskWork(root: TaskRoot, member: Member): Promise<boolean> {
  if (isDevTask(root)) return assignToDev(root, member, 'retry')
  await team.tasks.reopen(root.id)
  return true
}
