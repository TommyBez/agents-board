import type { Board, MessageView, TaskView } from '@vercel/board'

import { handleOf } from '../../lib/board/actors'
import { boardPrincipal } from '../../lib/board/connection'
import type { Database } from '../../lib/db/database'
import { bindTaskResume, claimForTask, isExpired } from '../../lib/dev-agent/records'
import type { DeliveryAttempt } from '../../lib/dev-agent/records'
import { awaitsAnswer, devTaskOf } from '../../lib/dev-agent/tasks'
import { currentDecision, decisionReceipt } from '../../lib/tasks/decisions'
import type { Decision } from '../../lib/tasks/decisions'
import { isFrozen, isStopped, isTaskRoot } from '../../lib/tasks/permissions'
import { currentTask, isOpen } from '../../lib/tasks/state'
import { withReaders } from './recipients'
import { standingOf } from './standing'
import type { DevChannel, Giver } from './standing'

type DecisionReceipt = Pick<Decision, 'id' | 'choice'>

type Assignment = {
  status: 'ready'
  root: MessageView
  trigger: MessageView
  receipt?: DecisionReceipt
} & ({ task: 'claim' } | { task: null; decision?: Decision } | { task: 'held'; epoch: number })

type Work = Assignment & { giver: Giver; place: DevChannel; readers: string }

type Verdict<Ready = Assignment> =
  | Ready
  | { status: 'refused' | 'expired'; note: string }
  | { status: 'deferred'; note: string; boardWillWakeIt: boolean }
  | { status: 'failed'; error: unknown }

const taskWork = (root: MessageView, trigger: MessageView, epoch: number | null, principal: string): Verdict => {
  const task = devTaskOf(currentTask(root), principal)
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
  principal: string
): Promise<Verdict> => {
  const task = devTaskOf(root, principal)
  if (task?.state === 'claimed') {
    const claim = await claimForTask(db, root.id)
    if (claim?.epoch === task.epoch) {
      return { status: 'ready', root, trigger, task: 'held', epoch: task.epoch }
    }
  }
  const current = devTaskOf(currentTask(root), principal)
  if (current?.state === 'claimed') {
    return { status: 'deferred', note: 'another delivery is claiming the task', boardWillWakeIt: false }
  }
  if (resumesTask && (!current || isOpen(current.state)) && current?.state !== 'blocked') {
    return taskWork(root, trigger, current?.epoch ?? null, principal)
  }
  return { status: 'ready', root, trigger, task: null }
}

const restarts = (task: TaskView, { taskEpoch }: DeliveryAttempt, receipt: DecisionReceipt | undefined): boolean => {
  if (receipt) {
    return taskEpoch === null && receipt.choice !== 'revise' && isOpen(task.state) && task.state !== 'blocked'
  }
  return awaitsAnswer({ task }) && (taskEpoch === null || taskEpoch === task.epoch)
}

const authorizedWork = async (
  db: Database,
  team: Board,
  root: MessageView,
  trigger: MessageView,
  record: DeliveryAttempt,
  receipt: DecisionReceipt | undefined,
  { organizationId }: DevChannel
): Promise<Verdict> => {
  const principal = await boardPrincipal(team)
  const task = devTaskOf(root, principal)
  if (task && isStopped({ task })) {
    return { status: 'ready', root, trigger, task: null, decision: await currentDecision(db, organizationId, root.id) }
  }
  if (!task || !restarts(task, record, receipt)) {
    return await replyWork(db, root, trigger, record.taskEpoch !== null, principal)
  }
  try {
    if (!(await bindTaskResume(db, record, task.epoch))) {
      return { status: 'refused', note: 'dispatch withdrawn' }
    }
    const resumed = task.state === 'blocked' ? await team.tasks.unblock(root.id) : root
    return await replyWork(db, resumed, trigger, true, principal)
  } catch (error) {
    return { status: 'failed', error }
  }
}

const messageWork = async (
  db: Database,
  team: Board,
  { root, replies }: { root: MessageView; replies: MessageView[] },
  record: DeliveryAttempt,
  place: DevChannel
): Promise<Verdict> => {
  const trigger = root.id === record.messageId ? root : replies.find((message) => message.id === record.messageId)
  if (!trigger || trigger.deleted) {
    return { status: 'refused', note: 'message not found' }
  }
  const receipt = await decisionReceipt(db, trigger.id)
  const work = await authorizedWork(db, team, root, trigger, record, receipt, place)
  return work.status === 'ready' ? { ...work, receipt } : work
}

export const prepareDispatch = async (db: Database, team: Board, record: DeliveryAttempt): Promise<Verdict<Work>> => {
  if (isExpired(record)) {
    return { status: 'expired', note: 'expired' }
  }
  const standing = await standingOf(db, record.userId, record.channel)
  if (!standing.ok) {
    return { status: 'refused', note: standing.reason }
  }
  const { giver, place } = standing

  const { message: root, replies } = await team.thread(record.threadId)
  if (root.id !== record.threadId || root.channel !== record.channel || root.deleted) {
    return { status: 'refused', note: 'thread moved or deleted' }
  }

  const decision =
    record.kind === 'task'
      ? taskWork(root, root, record.taskEpoch, await boardPrincipal(team))
      : await messageWork(db, team, { root, replies }, record, place)
  if (decision.status !== 'ready') {
    return decision
  }
  const [{ readers }] = await withReaders(db, [place])
  return { ...decision, giver, place, readers }
}

const statusOf = (work: Assignment): string => {
  const { id } = work.root
  if (work.task === 'claim') {
    return ` Il task ${id} è già preso a tuo nome.`
  }
  if (work.task === 'held') {
    return ` Riguarda il task ${id}.`
  }
  if (!work.decision) {
    return ''
  }
  return isTaskRoot(work.root) && isFrozen(work.root, work.decision)
    ? ` Il task ${id} aspetta una decisione formale e questo messaggio non lo fa ripartire.`
    : ` Il task ${id} è fermo: serve una nuova proposta dopo la v${work.decision.version}.`
}

const answerLine = (work: Assignment, receipt: DecisionReceipt): string => {
  const author = `@${handleOf(work.trigger)}`
  const { id } = work.root
  if (work.task !== null) {
    return `${author} ha risposto alla decisione che avevi chiesto per il task ${id}. Il task è già preso a tuo nome.`
  }
  if (receipt.choice === 'revise' && work.decision?.id === receipt.id) {
    return `${author} ha chiesto modifiche alla decisione del task ${id}. Proponi una nuova versione o ritirala con task_request_decision.`
  }
  return `Messaggio ${work.trigger.id} di ${author}.${statusOf(work)}`
}

const requestLine = ({ giver, ...work }: Work): string => {
  const { root, trigger, receipt } = work
  if (receipt) {
    return `${answerLine(work, receipt)} Lavori per conto di @${giver.handle}.`
  }
  return work.task === 'claim' && trigger.id === root.id
    ? `@${giver.handle} ti ha dato il task ${root.id}: il suo testo è il messaggio che segue. È già preso a tuo nome. Se ci avevi già lavorato, rileggi il thread e riparti da lì.`
    : `Messaggio ${trigger.id} di @${giver.handle}.${statusOf(work)}`
}

export const workContext = (work: Work): string[] => {
  const { place, readers, root } = work
  return [`Spazio ${place.spaceName}, canale #${place.name} (${readers}), thread ${root.id}.`, requestLine(work)]
}
