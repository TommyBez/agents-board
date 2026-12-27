import type { Board, MessageView, TaskView } from '@vercel/board'

import { INTERNAL_SCOPE, readableChannel } from '../../lib/channels/visibility'
import type { Channel } from '../../lib/channels/visibility'
import type { Database } from '../../lib/db/database'
import { mentionsDev } from '../../lib/dev-agent/identity'
import { bindTaskResume, claimForTask, isExpired, isThreadAuthorized } from '../../lib/dev-agent/records'
import type { DeliveryAttempt } from '../../lib/dev-agent/records'
import { devTaskOf } from '../../lib/dev-agent/tasks'
import { INTERNAL } from '../../lib/spaces/identity'
import { currentDecision, decisionReceipt } from '../../lib/tasks/decisions'
import type { Decision } from '../../lib/tasks/decisions'
import { isFrozen, isStopped, isTaskRoot } from '../../lib/tasks/permissions'
import { currentTask, isOpen } from '../../lib/tasks/state'
import { isAdminAuthor } from './admin'
import type { ActiveAdmin } from './admin'

type Assignment = {
  status: 'ready'
  root: MessageView
  trigger: MessageView
} & ({ task: 'claim' } | { task: null; decision?: Decision } | { task: 'held'; epoch: number })

type Work = Assignment & { channel: Channel }

type Verdict<Ready = Assignment> =
  | Ready
  | { status: 'refused' | 'expired'; note: string }
  | { status: 'deferred'; note: string; boardWillWakeIt: boolean }
  | { status: 'failed'; error: unknown }

const taskWork = (root: MessageView, trigger: MessageView, epoch: number | null, facts: ActiveAdmin): Verdict => {
  const task = devTaskOf(currentTask(root), facts.appPrincipal)
  if (root.deleted || !task) {
    return { status: 'refused', note: 'not a task of Dev' }
  }
  if (task.epoch !== epoch) {
    return { status: 'refused', note: 'task changed since authorization' }
  }
  if (task.state === 'waiting' || task.state === 'blocked') {
    return { status: 'deferred', note: task.state, boardWillWakeIt: true }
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
): Promise<Verdict> => {
  const task = devTaskOf(root, facts.appPrincipal)
  if (task?.state === 'claimed') {
    const claim = await claimForTask(db, root.id)
    if (claim?.epoch === task.epoch) {
      return { status: 'ready', root, trigger, task: 'held', epoch: task.epoch }
    }
  }
  const current = devTaskOf(currentTask(root), facts.appPrincipal)
  if (current?.state === 'claimed') {
    return { status: 'deferred', note: 'another delivery is claiming the task', boardWillWakeIt: false }
  }
  if (resumesTask && (!current || isOpen(current.state)) && current?.state !== 'blocked') {
    return taskWork(root, trigger, current?.epoch ?? null, facts)
  }
  return { status: 'ready', root, trigger, task: null }
}

const restarts = (task: TaskView, { taskEpoch }: DeliveryAttempt, receipt: Pick<Decision, 'choice'> | undefined): boolean => {
  if (receipt) {
    return taskEpoch === null && receipt.choice !== 'revise' && isOpen(task.state) && task.state !== 'blocked'
  }
  return task.state === 'blocked' && (taskEpoch === null || taskEpoch === task.epoch)
}

const authorizedWork = async (
  db: Database,
  team: Board,
  root: MessageView,
  trigger: MessageView,
  record: DeliveryAttempt,
  facts: ActiveAdmin
): Promise<Verdict> => {
  const task = devTaskOf(root, facts.appPrincipal)
  if (task && isStopped({ task })) {
    return { status: 'ready', root, trigger, task: null, decision: await currentDecision(db, INTERNAL, root.id) }
  }
  if (!task || !restarts(task, record, await decisionReceipt(db, trigger.id))) {
    return await replyWork(db, root, trigger, record.taskEpoch !== null, facts)
  }
  try {
    if (!(await bindTaskResume(db, record, task.epoch))) {
      return { status: 'refused', note: 'dispatch withdrawn' }
    }
    const resumed = task.state === 'blocked' ? await team.tasks.unblock(root.id) : root
    return await replyWork(db, resumed, trigger, true, facts)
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
): Promise<Verdict> => {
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

export const prepareDispatch = async (db: Database, team: Board, record: DeliveryAttempt, facts: ActiveAdmin): Promise<Verdict<Work>> => {
  if (isExpired(record)) {
    return { status: 'expired', note: 'expired' }
  }
  if (record.adminUserId !== facts.adminUserId) {
    return { status: 'refused', note: 'written for another administrator' }
  }
  const channel = await readableChannel(db, record.channel, facts.adminUserId, INTERNAL_SCOPE)
  if (!channel) {
    return { status: 'refused', note: 'channel archived or no longer readable by the administrator' }
  }

  const { message: root, replies } = await team.thread(record.threadId)
  if (root.id !== record.threadId || root.channel !== record.channel || root.deleted) {
    return { status: 'refused', note: 'thread moved or deleted' }
  }

  const decision =
    record.kind === 'task' ? taskWork(root, root, record.taskEpoch, facts) : await messageWork(db, team, { root, replies }, record, facts)
  return decision.status === 'ready' ? { ...decision, channel } : decision
}

const stoppedLine = (root: MessageView, { version, handle, ...decision }: Decision): string => {
  const reason =
    isTaskRoot(root) && isFrozen(root, decision)
      ? `aspetta la decisione formale v${version} di @${handle}`
      : `serve una nuova proposta dopo la v${version}`
  return `Il task ${root.id} è fermo: ${reason}.`
}

export const workContext = (work: Work, facts: ActiveAdmin): string[] => {
  const where = `nel canale #${work.channel.name}, thread ${work.root.id}`
  if (work.task === 'claim' && work.trigger.id === work.root.id) {
    return [
      `@${facts.adminHandle} (amministratore) ti ha assegnato il task ${work.root.id} ${where}; il suo testo è il messaggio che segue. Il task è già preso a tuo nome.`,
    ]
  }
  const message = `Messaggio di @${facts.adminHandle} (amministratore) ${where}, messaggio ${work.trigger.id}.`
  if (work.task === null) {
    return [message, ...(work.decision ? [stoppedLine(work.root, work.decision)] : [])]
  }
  return [`${message} Lavori sul task ${work.root.id}, già preso a tuo nome.`]
}
