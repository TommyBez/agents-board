import 'server-only'
import { createHash, randomUUID } from 'node:crypto'

import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm'

import { asBoardError } from '@/lib/board/errors'
import { readableRoot } from '@/lib/board/threads'
import { db, pool } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { profile, spaceDecision as decision } from '@/lib/db/schema'
import { assertTaskAccess, blockTask, resumeTask, taskRootOf } from '@/lib/tasks/commands'
import { TaskRefusalError } from '@/lib/tasks/outcomes'
import { actsInPerson, holdsClaim, mayRevise, taskAssignee } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { AWAITING_APPROVAL } from '@/lib/tasks/state'

import type { HumanActor, SpaceActor } from './actor'
import { CHOICES, isChoice, isOpenDecision, OPEN_DECISIONS } from './decision-state'
import { expectedResult } from './expected-result'
import type { Side } from './identity'
import { DECISION_TTL_MS, MAX_DECISION_TEXT } from './limits'
import { activeMembership, contactOf, isContact } from './membership'
import { SpaceError } from './model'
import { SpaceRefusalError } from './refusals'
import type { SpaceRefusalCode } from './refusals'

type DecisionRow = typeof decision.$inferSelect
export type Decision = DecisionRow & { handle: string | null }

const wrongPerson = 'Può rispondere solo il referente indicato, con il proprio account.'

const refuse: (code: SpaceRefusalCode) => never = (code) => {
  throw new SpaceRefusalError(code)
}

const fingerprint = (root: TaskRoot) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        root.id,
        root.channel,
        root.revision,
        root.text,
        root.attachments.map((f) => f.id),
        root.task.by,
        taskAssignee(root),
        root.task.needs,
        expectedResult(root)?.text,
        root.labels.project,
        root.labels.due,
      ])
    )
    .digest('hex')

const awaits = (root: TaskRoot) => root.task.blocked?.kind === AWAITING_APPROVAL
const matches = (row: DecisionRow, root: TaskRoot) =>
  root.task.state === 'blocked' && awaits(root) && row.epoch === root.task.epoch && row.fingerprint === fingerprint(root)
const topic = (spaceId: string, task: string) => and(eq(decision.organizationId, spaceId), eq(decision.taskId, task))

const columns = { record: decision, handle: profile.handle }
const withHandle = ({ record, handle }: { record: DecisionRow; handle: string | null }): Decision => ({ ...record, handle })

export const decisionHistory = async (spaceId: string, taskId: string): Promise<Decision[]> => {
  const rows = await db
    .select(columns)
    .from(decision)
    .leftJoin(profile, eq(profile.userId, decision.deciderId))
    .where(topic(spaceId, taskId))
    .orderBy(desc(decision.version))
  return rows.map(withHandle)
}

export const latestDecisions = async (spaceId: string): Promise<Decision[]> => {
  const rows = await db
    .selectDistinctOn([decision.taskId], columns)
    .from(decision)
    .leftJoin(profile, eq(profile.userId, decision.deciderId))
    .where(eq(decision.organizationId, spaceId))
    .orderBy(decision.taskId, desc(decision.version))
  return rows.map(withHandle)
}

export const waitingDecision = async (spaceId: string, taskId: string, epoch: number): Promise<DecisionRow | undefined> => {
  const [row] = await db
    .select()
    .from(decision)
    .where(and(topic(spaceId, taskId), eq(decision.status, 'waiting'), eq(decision.epoch, epoch), gt(decision.expiresAt, sql`now()`)))
  return row
}

export const currentDecision = async (spaceId: string, taskId: string): Promise<Decision | undefined> => {
  const [row] = await decisionHistory(spaceId, taskId)
  return row
}

const validContact = sql`exists(select 1 ${sql.raw(activeMembership)}
  where o.status='active' and o.id=${decision.organizationId} and m."userId"=${decision.deciderId}
    and m.side=${decision.side} and ${sql.raw(isContact)})`

const current = async (actor: SpaceActor, id: string) => {
  const root = await readableRoot(id, await actor.shared.live())
  if (!root || root.channel !== actor.shared.space.path) {
    refuse('decision_stale')
  }
  return taskRootOf(root)
}

export const requestDecision = async (
  actor: SpaceActor,
  root: TaskRoot,
  input: {
    epoch: number
    question: string
    consequence: string
    side: Side
    replaces?: number
  }
): Promise<{ decision: Decision; notified: boolean }> => {
  const { space } = actor.shared
  const question = input.question.trim()
  const consequence = input.consequence.trim()
  if (!question || !consequence || question.length > MAX_DECISION_TEXT || consequence.length > MAX_DECISION_TEXT) {
    refuse('question_invalid')
  }
  await assertTaskAccess(actor, root.channel)
  await actor.writeText(root.channel, question)
  const deciderId = await contactOf(pool, space.id, input.side)
  const prepared = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${space.id}:${root.id}`},0))`)
    const [last] = await tx.select().from(decision).where(topic(space.id, root.id)).orderBy(desc(decision.version)).limit(1).for('update')
    const same =
      last &&
      last.requestedBy === actor.profile &&
      last.question === question &&
      last.consequence === consequence &&
      last.side === input.side
    if (
      last &&
      isOpenDecision(last.status) &&
      same &&
      last.deciderId === deciderId &&
      last.expiresAt > new Date() &&
      ((last.status === 'preparing' && last.fingerprint === fingerprint(root) && (last.epoch === root.task.epoch || awaits(root))) ||
        matches(last, root))
    ) {
      return last
    }
    if (root.task.epoch !== input.epoch || taskAssignee(root) !== actor.profile) {
      refuse('decision_stale')
    }
    if (root.task.state === 'blocked') {
      if (
        !last ||
        last.requestedBy !== actor.profile ||
        last.status === 'answered' ||
        last.status === 'resumed' ||
        input.replaces !== last.version ||
        !mayRevise(actor, root)
      ) {
        refuse('decision_stale')
      }
    } else if (!holdsClaim(actor, root)) {
      refuse('claim_not_held')
    }
    if (last && isOpenDecision(last.status)) {
      await tx.update(decision).set({ status: 'superseded' }).where(eq(decision.id, last.id))
    }
    const [created] = await tx
      .insert(decision)
      .values({
        id: randomUUID(),
        organizationId: space.id,
        taskId: root.id,
        version: (last?.version ?? 0) + 1,
        epoch: root.task.epoch,
        fingerprint: fingerprint(root),
        side: input.side,
        requestedBy: actor.profile,
        deciderId,
        question,
        consequence,
        status: 'preparing',
        expiresAt: new Date(Date.now() + DECISION_TTL_MS),
      })
      .returning()
    return created
  })
  let latest = root
  if (prepared.status === 'preparing') {
    latest = await current(actor, root.id)
    if (latest.task.state !== 'blocked') {
      if (latest.task.epoch !== prepared.epoch || !holdsClaim(actor, latest) || fingerprint(latest) !== prepared.fingerprint) {
        refuse('decision_stale')
      }
      const blocked = await blockTask(actor, latest, {
        reason: 'In attesa del referente.',
        epoch: prepared.epoch,
        kind: AWAITING_APPROVAL,
      })
      latest = taskRootOf(blocked.task)
    }
    if (!awaits(latest) || taskAssignee(latest) !== actor.profile || prepared.fingerprint !== fingerprint(latest)) {
      refuse('decision_stale')
    }
    await db
      .update(decision)
      .set({ status: 'waiting', epoch: latest.task.epoch, fingerprint: fingerprint(latest) })
      .where(and(eq(decision.id, prepared.id), eq(decision.status, 'preparing')))
  }
  const asked = await currentDecision(space.id, root.id)
  if (!asked || asked.version !== prepared.version) {
    refuse('decision_stale')
  }
  await actor.taskChanged({ before: root, after: latest })
  if (asked.status !== 'waiting' || (asked.version === 1 && asked.handle)) {
    return { decision: asked, notified: true }
  }
  const note = asked.handle
    ? `@${asked.handle} nuova proposta da valutare · v${asked.version}.`
    : `Decisione v${asked.version} sospesa. Manca il referente.`
  await assertTaskAccess(actor, root.channel)
  try {
    await actor.board.reply(root.id, { id: `proposal-${prepared.id}`, text: await actor.writeText(root.channel, note), noSync: true })
    return { decision: asked, notified: true }
  } catch (error) {
    console.error('[t-board] decision notice not confirmed:', error)
    return { decision: asked, notified: false }
  }
}

export const answerDecision = async (actor: HumanActor, id: string, version: number, choice: string, detail: string) => {
  if (!actsInPerson(actor) || !isChoice(choice)) {
    throw new SpaceError(wrongPerson)
  }
  const answer = detail.trim()
  if ((choice !== 'accept' && !answer) || answer.length > MAX_DECISION_TEXT) {
    throw new SpaceError(`Indica i limiti o le modifiche richieste, entro ${MAX_DECISION_TEXT} caratteri.`)
  }
  const [row] = await db
    .select()
    .from(decision)
    .where(and(eq(decision.id, id), eq(decision.organizationId, actor.shared.space.id)))
  if (!row || row.deciderId !== actor.person.userId) {
    throw new SpaceError(wrongPerson)
  }
  await actor.writeText(actor.shared.space.path, answer)
  if (row.version !== version || row.status !== 'waiting' || !matches(row, await current(actor, row.taskId))) {
    refuse('decision_stale')
  }
  const [saved] = await db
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
    .returning()
  if (!saved) {
    refuse('decision_stale')
  }
  return deliverDecision(actor, id)
}

const isRefusal = (error: unknown) =>
  error instanceof SpaceError || error instanceof SpaceRefusalError || error instanceof TaskRefusalError || Boolean(asBoardError(error))

export const deliverDecision = async (actor: HumanActor, id: string) => {
  if (!actsInPerson(actor)) {
    throw new SpaceError(wrongPerson)
  }
  const [row] = await db
    .select()
    .from(decision)
    .where(
      and(
        eq(decision.id, id),
        eq(decision.organizationId, actor.shared.space.id),
        eq(decision.deciderId, actor.person.userId),
        eq(decision.status, 'answered'),
        validContact
      )
    )
  if (!row?.choice) {
    refuse('decision_stale')
  }
  const finish = async (status: 'revision' | 'resumed' | 'superseded') => {
    await db
      .update(decision)
      .set({ status })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered')))
    return status
  }
  try {
    const root = await current(actor, row.taskId)
    const key = `decision-${row.id}`
    if (!matches(row, root)) {
      if (
        row.replyId &&
        !['blocked', 'canceled'].includes(root.task.state) &&
        row.choice !== 'revise' &&
        fingerprint(root) === row.fingerprint
      ) {
        const receipt = await actor.board.thread(row.replyId, { limit: 1 })
        if (receipt?.message.id === row.taskId) {
          return await finish('resumed')
        }
      }
      return await finish('superseded')
    }
    const text = `Decisione v${row.version} · ${row.question}\n${CHOICES[row.choice].posted}${row.answer ? ` — ${row.answer}` : ''}`
    const reply = await actor.board.reply(row.taskId, { id: key, text: await actor.writeText(root.channel, text), noSync: true })
    const [saved] = await db
      .update(decision)
      .set({ replyId: reply.id })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered'), validContact))
      .returning({ id: decision.id })
    if (!saved) {
      refuse('decision_stale')
    }
    if (row.choice === 'revise') {
      return await finish('revision')
    }
    const latest = await current(actor, row.taskId)
    if (!matches(row, latest)) {
      return await finish('superseded')
    }
    const [active] = await db
      .select({ id: decision.id })
      .from(decision)
      .where(and(eq(decision.id, id), eq(decision.status, 'answered'), validContact))
    if (!active) {
      refuse('decision_stale')
    }
    await resumeTask(actor, latest)
    return await finish('resumed')
  } catch (error) {
    if (!isRefusal(error)) {
      console.error('[t-board] decision saved but not delivered:', error)
    }
    return 'answered' as const
  }
}

export const withdrawDecisions = async (
  writer: typeof db | Tx,
  spaceId: string,
  { taskId, side, deciderId }: { taskId?: string; side?: Side; deciderId?: string }
) => {
  await writer
    .update(decision)
    .set({ status: 'superseded' })
    .where(
      and(
        eq(decision.organizationId, spaceId),
        inArray(decision.status, OPEN_DECISIONS),
        taskId ? eq(decision.taskId, taskId) : undefined,
        side ? eq(decision.side, side) : undefined,
        deciderId ? eq(decision.deciderId, deciderId) : undefined
      )
    )
}
