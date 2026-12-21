import type { Board, MessageView } from '@vercel/board'

import { sameActor } from '../../lib/board/connection'
import { channelVisibility, INTERNAL_SCOPE } from '../../lib/channels/visibility'
import type { Database } from '../../lib/db/database'
import { mentionsDev } from '../../lib/dev-agent/identity'
import { bindTaskResume, claimForTask, isExpired, isThreadAuthorized } from '../../lib/dev-agent/records'
import type { DeliveryAttempt } from '../../lib/dev-agent/records'
import { devTaskOf } from '../../lib/dev-agent/tasks'
import { currentTask, isOpen } from '../../lib/tasks/state'
import { hasAdmin, isAdminAuthor } from './admin'
import type { ActiveAdmin, AdminFacts } from './admin'

type Work = {
  status: 'ready'
  root: MessageView
  trigger: MessageView
} & ({ task: 'claim' | null } | { task: 'held'; epoch: number })

type Decision =
  | Work
  | { status: 'refused' | 'expired'; note: string }
  | { status: 'deferred'; note: string; boardWillWakeIt: boolean }
  | { status: 'failed'; error: unknown }

const taskWork = (root: MessageView, trigger: MessageView, epoch: number | null, facts: ActiveAdmin): Decision => {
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

const replyWork = async (
  db: Database,
  root: MessageView,
  trigger: MessageView,
  resumesTask: boolean,
  facts: ActiveAdmin
): Promise<Decision> => {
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

const authorizedWork = async (
  db: Database,
  team: Board,
  root: MessageView,
  trigger: MessageView,
  record: DeliveryAttempt,
  facts: ActiveAdmin
): Promise<Decision> => {
  const task = devTaskOf(root, facts)
  if (task?.state !== 'blocked' || (record.taskEpoch !== null && record.taskEpoch !== task.epoch)) {
    return await replyWork(db, root, trigger, record.taskEpoch !== null, facts)
  }
  try {
    if (!(await bindTaskResume(db, record, task.epoch))) {
      return { status: 'refused', note: 'dispatch withdrawn' }
    }
    return await replyWork(db, await team.tasks.unblock(root.id), trigger, true, facts)
  } catch (error) {
    return { status: 'failed', error }
  }
}

const messageWork = async (
  db: Database,
  team: Board,
  { root, replies }: { root: MessageView; replies: MessageView[] },
  record: DeliveryAttempt,
  facts: ActiveAdmin
): Promise<Decision> => {
  const trigger = root.id === record.messageId ? root : replies.find((message) => message.id === record.messageId)
  if (!trigger || trigger.deleted) {
    return { status: 'refused', note: 'message not found' }
  }
  if (!isAdminAuthor(trigger.by, facts)) {
    return { status: 'refused', note: 'not written by the administrator' }
  }
  if (!mentionsDev(trigger.text) && !(await isThreadAuthorized(db, record))) {
    return { status: 'refused', note: 'thread not opened to Dev' }
  }
  return await authorizedWork(db, team, root, trigger, record, facts)
}

export const prepareDispatch = async (db: Database, team: Board, record: DeliveryAttempt, facts: ActiveAdmin): Promise<Decision> => {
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

  return await messageWork(db, team, { root, replies }, record, facts)
}

export const workContext = (work: Work, facts: ActiveAdmin): string[] => {
  const where = `nel canale #${work.root.channel}, thread ${work.root.id}`
  if (work.task === 'claim' && work.trigger.id === work.root.id) {
    return [
      `@${facts.adminHandle} (amministratore) ti ha assegnato il task ${work.root.id} ${where}; il suo testo è il messaggio che segue. Il task è già preso a tuo nome.`,
    ]
  }
  const message = `Messaggio di @${facts.adminHandle} (amministratore) ${where}, messaggio ${work.trigger.id}.`
  return [work.task ? `${message} Lavori sul task ${work.root.id}, già preso a tuo nome.` : message]
}

export const mayPublishFrom = (
  root: Pick<MessageView, 'task' | 'by' | 'deleted' | 'labels'>,
  facts: AdminFacts,
  now = Date.now()
): boolean => {
  if (root.deleted || !hasAdmin(facts)) {
    return false
  }
  if (!root.task) {
    return true
  }
  const task = devTaskOf(currentTask(root, now), facts)
  return task?.state === 'claimed' && !!task.claim && sameActor(task.claim.actor, task.for)
}
