import type { Board, MessageView } from '@vercel/board'
import { sameActor } from '../../lib/board/connection'
import { channelVisibility } from '../../lib/channels/visibility'
import type { Queryable } from '../../lib/db/queryable'
import { mentionsDev } from '../../lib/dev-agent/identity'
import { bindTaskResume, claimForTask, isExpired, isThreadAuthorized, type DeliveryAttempt } from '../../lib/dev-agent/records'
import { devTaskOf } from '../../lib/dev-agent/tasks'
import { currentTask } from '../../lib/tasks/state'
import { hasAdmin, isAdminAuthor, type ActiveAdmin, type AdminFacts } from './admin'

type Work = {
  status: 'ready'
  root: MessageView
  trigger: MessageView
} & ({ task: 'claim' | null } | { task: 'held'; epoch: number })

type Decision = Work | { status: 'refused' | 'expired' | 'deferred'; note: string } | { status: 'failed'; error: unknown }

function taskWork(root: MessageView, trigger: MessageView, epoch: number | null, facts: ActiveAdmin): Decision {
  const task = devTaskOf(root, facts)
  if (root.deleted || !task) return { status: 'refused', note: 'not a task the administrator gave Dev' }
  if (task.epoch !== epoch) return { status: 'refused', note: 'task changed since authorization' }
  if (task.state === 'waiting') return { status: 'deferred', note: 'waiting' }
  if (task.state !== 'ready') return { status: 'refused', note: `task is ${task.state}` }
  return { status: 'ready', root, trigger, task: 'claim' }
}

// A dispatch records an earlier decision. Check both the current Board state and current access
// before trusting a message, even when a scheduled recovery found the record.
export async function prepareDispatch(db: Queryable, team: Board, record: DeliveryAttempt, facts: ActiveAdmin): Promise<Decision> {
  if (isExpired(record)) return { status: 'expired', note: 'expired' }
  if (record.adminUserId !== facts.adminUserId) return { status: 'refused', note: 'written for another administrator' }
  const access = await channelVisibility(db, record.channel, facts.adminUserId)
  if (access === 'archived') return { status: 'refused', note: 'channel archived' }
  if (access === 'forbidden') return { status: 'refused', note: 'the administrator left the private channel' }

  const { message: root, replies } = await team.thread(record.threadId)
  if (root.id !== record.threadId || root.channel !== record.channel || root.deleted) return { status: 'refused', note: 'thread moved or deleted' }

  if (record.kind === 'task') return taskWork(root, root, record.taskEpoch, facts)

  const trigger = root.id === record.messageId ? root : replies.find((message) => message.id === record.messageId)
  if (!trigger || trigger.deleted) return { status: 'refused', note: 'message not found' }
  if (!isAdminAuthor(trigger.by, facts)) return { status: 'refused', note: 'not written by the administrator' }
  if (!mentionsDev(trigger.text) && !(await isThreadAuthorized(db, record))) return { status: 'refused', note: 'thread not opened to Dev' }

  const task = devTaskOf(root, facts)
  if (task?.state === 'blocked' && (record.taskEpoch == null || record.taskEpoch === task.epoch)) {
    try {
      if (!(await bindTaskResume(db, record, task.epoch))) return { status: 'refused', note: 'dispatch withdrawn' }
      // Board can keep the task waiting on a prerequisite after the administrator has answered.
      return taskWork(await team.tasks.unblock(root.id), trigger, task.epoch, facts)
    } catch (error) {
      // The authorized administrator can receive a diagnostic for a failed resume.
      return { status: 'failed', error }
    }
  }
  if (record.taskEpoch != null) return taskWork(root, trigger, record.taskEpoch, facts)
  if (task?.state === 'claimed' && (await claimForTask(db, root.id))?.epoch === task.epoch) {
    return { status: 'ready', root, trigger, task: 'held', epoch: task.epoch }
  }
  return { status: 'ready', root, trigger, task: null }
}

// The standing rules (closing a task, untrusted thread text) are in the instructions, said once.
export function workContext(work: Work, facts: ActiveAdmin): string[] {
  const where = `nel canale #${work.root.channel}, thread ${work.root.id}`
  if (work.task === 'claim' && work.trigger.id === work.root.id) {
    return [`@${facts.adminHandle} (amministratore) ti ha assegnato il task ${work.root.id} ${where}; il suo testo è il messaggio che segue. Il task è già preso a tuo nome.`]
  }
  const message = `Messaggio di @${facts.adminHandle} (amministratore) ${where}, messaggio ${work.trigger.id}.`
  return [work.task ? `${message} Lavori sul task ${work.root.id}, già preso a tuo nome.` : message]
}

// Approval may resume the task under a new lease. Board may retain an old holder when the reservation changes.
export function mayPublishFrom(root: Pick<MessageView, 'task' | 'by' | 'deleted' | 'labels'>, facts: AdminFacts, now = Date.now()): boolean {
  if (root.deleted || !hasAdmin(facts)) return false
  if (!root.task) return true
  const task = devTaskOf(currentTask(root, now), facts)
  return task?.state === 'claimed' && !!task.claim && sameActor(task.claim.actor, task.for)
}
