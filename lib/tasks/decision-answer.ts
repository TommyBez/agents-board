import 'server-only'
import { and, eq, gt, sql } from 'drizzle-orm'

import { team } from '@/lib/board'
import { asBoardError } from '@/lib/board/errors'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { organization, spaceDecision as decision, user } from '@/lib/db/schema'
import { devDecisionAnswered } from '@/lib/dev-agent/app'
import { SpaceError } from '@/lib/spaces/model'

import type { TaskActor } from './actor'
import { followTask, taskRootOf } from './commands'
import { CHOICES, CLOSED_DECISIONS, isChoice } from './decision-state'
import { isAsProposed, matchesProposal, validContact } from './decisions'
import { MAX_DECISION_TEXT } from './limits'
import { TaskRefusalError } from './outcomes'
import { actsInPerson } from './permissions'
import type { TaskRoot } from './permissions'

type DecisionRow = typeof decision.$inferSelect

const WRONG_PERSON = 'Only the designated contact can answer, with their own account.'

const currentRoot = async (actor: TaskActor, id: string): Promise<TaskRoot> => {
  const root = await readableRoot(id, await actor.live())
  if (!root) {
    throw new TaskRefusalError('decision_stale')
  }
  return taskRootOf(root)
}

export type Delivery = 'answered' | (typeof CLOSED_DECISIONS)[number]

export const answerDecision = async (actor: TaskActor, id: string, version: number, choice: string, detail: string): Promise<Delivery> => {
  if (!actsInPerson(actor) || !isChoice(choice)) {
    throw new SpaceError(WRONG_PERSON)
  }
  const answer = detail.trim()
  if ((choice !== 'accept' && !answer) || answer.length > MAX_DECISION_TEXT) {
    throw new SpaceError(`Enter the limits or the changes you request, up to ${MAX_DECISION_TEXT} characters.`)
  }
  const rows = await db
    .select()
    .from(decision)
    .where(and(eq(decision.id, id), eq(decision.organizationId, actor.space.id)))
  const row = rows.at(0)
  if (!row || row.deciderId !== actor.person.userId) {
    throw new SpaceError(WRONG_PERSON)
  }
  if (row.version !== version || row.status !== 'waiting' || !matchesProposal(row, await currentRoot(actor, row.taskId))) {
    throw new TaskRefusalError('decision_stale')
  }
  const saved = await db
    .update(decision)
    .set({ status: 'answered', answer, choice, decidedAt: new Date() })
    .where(
      and(
        eq(decision.id, row.id),
        eq(decision.version, version),
        eq(decision.status, 'waiting'),
        eq(decision.deciderId, actor.person.userId),
        gt(decision.expiresAt, sql`now()`),
        validContact
      )
    )
    .returning({ id: decision.id })
  if (saved.length === 0) {
    throw new TaskRefusalError('decision_stale')
  }
  return await deliverDecision(actor, id)
}

const isRefusal = (error: unknown) => error instanceof SpaceError || error instanceof TaskRefusalError || Boolean(asBoardError(error))

const outcomeOfAnotherDelivery = async (reader: Database, row: DecisionRow) => {
  const [{ status }] = await reader.select({ status: decision.status }).from(decision).where(eq(decision.id, row.id))
  return CLOSED_DECISIONS.find((closed) => closed === status) ?? 'answered'
}

const resumeWhileTheAnswerStands = async (actor: TaskActor, row: DecisionRow, root: TaskRoot) =>
  await db.transaction(async (tx) => {
    await tx
      .select({ id: user.id })
      .from(organization)
      .innerJoin(user, eq(user.id, actor.person.userId))
      .where(eq(organization.id, row.organizationId))
      .for('share')
    const standing = await tx
      .select({ id: decision.id })
      .from(decision)
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered'), validContact))
      .for('update')
    if (standing.length === 0) {
      return await outcomeOfAnotherDelivery(tx, row)
    }
    await followTask(actor.space, { before: root, after: await team.tasks.unblock(root.id) })
    await tx.update(decision).set({ status: 'resumed' }).where(eq(decision.id, row.id))
    return 'resumed' as const
  })

const tellDev = async (root: TaskRoot, replyId: string, delivery: Delivery): Promise<Delivery> => {
  if (delivery === 'resumed' || delivery === 'revision') {
    await devDecisionAnswered(root, replyId)
  }
  return delivery
}

export const deliverDecision = async (actor: TaskActor, id: string): Promise<Delivery> => {
  if (!actsInPerson(actor)) {
    throw new SpaceError(WRONG_PERSON)
  }
  const [row] = await db
    .select()
    .from(decision)
    .where(
      and(
        eq(decision.id, id),
        eq(decision.organizationId, actor.space.id),
        eq(decision.deciderId, actor.person.userId),
        eq(decision.status, 'answered'),
        validContact
      )
    )
  if (!row?.choice) {
    throw new TaskRefusalError('decision_stale')
  }
  const finish = async (status: (typeof CLOSED_DECISIONS)[number]) => {
    const { rowCount } = await db
      .update(decision)
      .set({ status })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered')))
    return rowCount === 1 ? status : await outcomeOfAnotherDelivery(db, row)
  }
  const finishMoved = async (root: TaskRoot) => {
    if (['blocked', 'canceled'].includes(root.task.state) || row.choice === 'revise' || !isAsProposed(row, root)) {
      return await finish('superseded')
    }
    const [{ replyId }] = await db.select({ replyId: decision.replyId }).from(decision).where(eq(decision.id, row.id))
    if (replyId === null) {
      return await finish('superseded')
    }
    const { message } = await actor.board.thread(replyId, { limit: 1 })
    return message.id === row.taskId ? await tellDev(root, replyId, await finish('resumed')) : await finish('superseded')
  }
  try {
    const root = await currentRoot(actor, row.taskId)
    const key = `decision-${row.id}`
    if (!matchesProposal(row, root)) {
      return await finishMoved(root)
    }
    const note = row.answer === null || row.answer === '' ? '' : ` — ${row.answer}`
    const text = `Decision v${row.version} · ${row.question}\n${CHOICES[row.choice].posted}${note}`
    const reply = await actor.board.reply(row.taskId, { id: key, text: await actor.writeText(root.channel, text), noSync: true })
    const saved = await db
      .update(decision)
      .set({ replyId: reply.id })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered'), validContact))
      .returning({ id: decision.id })
    if (saved.length === 0) {
      return await outcomeOfAnotherDelivery(db, row)
    }
    if (row.choice === 'revise') {
      return await tellDev(root, reply.id, await finish('revision'))
    }
    const latest = await currentRoot(actor, row.taskId)
    if (!matchesProposal(row, latest)) {
      return await finishMoved(latest)
    }
    return await tellDev(latest, reply.id, await resumeWhileTheAnswerStands(actor, row, latest))
  } catch (error) {
    if (!isRefusal(error)) {
      console.error('[t-board] decision saved but not delivered:', error)
    }
    return 'answered'
  }
}
