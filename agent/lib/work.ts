import type { Board, MessageView } from '@vercel/board'

import { channelVisibility, INTERNAL_SCOPE } from '../../lib/channels/visibility'
import type { Database } from '../../lib/db/database'
import { mentionsDev } from '../../lib/dev-agent/identity'
import { bindTaskResume, claimForTask, isExpired, isThreadAuthorized } from '../../lib/dev-agent/records'
import type { DeliveryAttempt } from '../../lib/dev-agent/records'
import { devTaskOf } from '../../lib/dev-agent/tasks'
import { currentTask, isOpen } from '../../lib/tasks/state'
import { roleOf } from './admin'
import type { AdminFacts } from './admin'

interface Delivery {
  db: Database
  team: Board
  record: DeliveryAttempt
  facts: AdminFacts
}

type Work = {
  status: 'ready'
  root: MessageView
  trigger: MessageView
} & ({ task: 'claim' | null } | { task: 'held'; epoch: number })

export type Decision =
  | Work
  | { status: 'refused' | 'expired'; note: string }
  | { status: 'deferred'; note: string; boardWillWakeIt: boolean }
  | { status: 'failed'; error: unknown; threadVerified: boolean }

const taskWork = (root: MessageView, trigger: MessageView, epoch: number | null, facts: AdminFacts): Decision => {
  const task = devTaskOf(currentTask(root), facts)
  if (root.deleted || !task) {
    return { status: 'refused', note: 'not a task the administrator gave Dev' }
  }
  if (task.epoch !== epoch) {
    return { status: 'refused', note: 'task changed since authorization' }
  }
  if (task.state === 'waiting') {
    return { status: 'deferred', note: 'waiting', boardWillWakeIt: true }
  }
  if (task.state !== 'ready') {
    return { status: 'refused', note: `task is ${task.state}` }
  }
  return { status: 'ready', root, trigger, task: 'claim' }
}

const replyWork = async ({ db, facts }: Delivery, root: MessageView, trigger: MessageView, resumesTask: boolean): Promise<Decision> => {
  const task = devTaskOf(root, facts)
  if (task?.state === 'claimed') {
    const claim = await claimForTask(db, root.id)
    if (claim?.epoch === task.epoch) {
      return { status: 'ready', root, trigger, task: 'held', epoch: task.epoch }
    }
  }
  const current = devTaskOf(currentTask(root), facts)
  if (current?.state === 'claimed') {
    return { status: 'deferred', note: 'another delivery is claiming the task', boardWillWakeIt: false }
  }
  if (resumesTask && (!current || isOpen(current.state)) && current?.state !== 'blocked') {
    return taskWork(root, trigger, current?.epoch ?? null, facts)
  }
  return { status: 'ready', root, trigger, task: null }
}

const authorizedWork = async (delivery: Delivery, root: MessageView, trigger: MessageView): Promise<Decision> => {
  const { db, team, record, facts } = delivery
  const task = devTaskOf(root, facts)
  if (task?.state !== 'blocked' || (record.taskEpoch !== null && record.taskEpoch !== task.epoch)) {
    return await replyWork(delivery, root, trigger, record.taskEpoch !== null)
  }
  try {
    if (!(await bindTaskResume(db, record, task.epoch))) {
      return { status: 'refused', note: 'dispatch withdrawn' }
    }
    return await replyWork(delivery, await team.tasks.unblock(root.id), trigger, true)
  } catch (error) {
    return { status: 'failed', error, threadVerified: true }
  }
}

export const prepareDispatch = async (delivery: Delivery): Promise<Decision> => {
  const { db, team, record, facts } = delivery
  if (isExpired(record)) {
    return { status: 'expired', note: 'expired' }
  }
  if (record.adminUserId !== facts.adminUserId) {
    return { status: 'refused', note: 'written for another administrator' }
  }
  const access = await channelVisibility(db, record.channel, facts.adminUserId, INTERNAL_SCOPE)
  if (access === 'archived') {
    return { status: 'refused', note: 'channel archived' }
  }
  if (access === 'forbidden') {
    return { status: 'refused', note: 'the administrator left the private channel' }
  }

  const { message: root, replies } = await team.thread(record.threadId)
  if (root.id !== record.threadId || root.channel !== record.channel || root.deleted) {
    return { status: 'refused', note: 'thread moved or deleted' }
  }
  if (record.kind === 'task') {
    return taskWork(root, root, record.taskEpoch, facts)
  }

  const trigger = [root, ...replies].find((message) => message.id === record.messageId)
  if (!trigger || trigger.deleted) {
    return { status: 'refused', note: 'message not found' }
  }
  if (roleOf(trigger.by, facts) !== 'administrator') {
    return { status: 'refused', note: 'not written by the administrator' }
  }
  if (!mentionsDev(trigger.text) && !(await isThreadAuthorized(db, record))) {
    return { status: 'refused', note: 'thread not opened to Dev' }
  }
  return await authorizedWork(delivery, root, trigger)
}

export const workContext = ({ root, trigger, task }: Work, { adminHandle }: AdminFacts): string => {
  const where = `nel canale #${root.channel}, thread ${root.id}`
  if (task === 'claim' && trigger.id === root.id) {
    return `@${adminHandle} (amministratore) ti ha assegnato il task ${root.id} ${where}; il suo testo è il messaggio che segue. Il task è già preso a tuo nome.`
  }
  const message = `Messaggio di @${adminHandle} (amministratore) ${where}, messaggio ${trigger.id}.`
  return task ? `${message} Lavori sul task ${root.id}, già preso a tuo nome.` : message
}
