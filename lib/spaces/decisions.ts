import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, desc, eq, exists, getTableColumns, gt, inArray, sql } from 'drizzle-orm'
import type { Column } from 'drizzle-orm'

import { asBoardError } from '@/lib/board/errors'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { organization, profile, spaceDecision as decision, user } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { ensure, RefusalError } from '@/lib/refusals'
import { assertTaskAccess, blockTask, resumeTask, taskRootOf } from '@/lib/tasks/commands'
import { actsInPerson, holdsClaim, mayRevise, taskAssignee } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { AWAITING_APPROVAL } from '@/lib/tasks/state'
import { demand, UserError } from '@/lib/user-error'

import type { HumanActor, SpaceActor } from './actor'
import { CHOICES, CLOSED_DECISIONS, isChoice, isOpenDecision, OPEN_DECISIONS } from './decision-state'
import { expectedResult } from './expected-result'
import type { Side } from './identity'
import { DECISION_TTL_MS, MAX_DECISION_TEXT } from './limits'
import { activeMembership } from './membership'

type DecisionRow = typeof decision.$inferSelect
export type Decision = DecisionRow & { handle: string | null }

const wrongPerson = 'Può rispondere solo il referente indicato, con il proprio account.'

const fingerprint = (root: TaskRoot) =>
  digestOf([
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

const awaits = (root: TaskRoot) => root.task.blocked?.kind === AWAITING_APPROVAL
const matches = (row: DecisionRow, root: TaskRoot) =>
  root.task.state === 'blocked' && awaits(root) && row.epoch === root.task.epoch && row.fingerprint === fingerprint(root)

const topic = (spaceId: string, task: string) => and(eq(decision.organizationId, spaceId), eq(decision.taskId, task))
const addressedTo = ({ person, shared }: HumanActor, id: string) =>
  and(eq(decision.id, id), eq(decision.organizationId, shared.space.id), eq(decision.deciderId, person.userId))
const waiting = and(eq(decision.status, 'waiting'), gt(decision.expiresAt, sql`now()`))
const answered = (id: string) => and(eq(decision.id, id), eq(decision.status, 'answered'))
const contactIn = (space: string | Column, side: Side | Column) =>
  and(eq(activeMembership.status, 'active'), eq(activeMembership.id, space), eq(activeMembership.side, side), activeMembership.contact)
const currentDecider = and(contactIn(decision.organizationId, decision.side), eq(activeMembership.userId, decision.deciderId))
const validContact = exists(db.select({ id: activeMembership.id }).from(activeMembership).where(currentDecider))

const columns = { ...getTableColumns(decision), handle: profile.handle }

export const decisionHistory = async (spaceId: string, taskId: string): Promise<Decision[]> =>
  await db
    .select(columns)
    .from(decision)
    .leftJoin(profile, eq(profile.userId, decision.deciderId))
    .where(topic(spaceId, taskId))
    .orderBy(desc(decision.version))

export const latestDecisions = async (spaceId: string): Promise<Decision[]> =>
  await db
    .selectDistinctOn([decision.taskId], columns)
    .from(decision)
    .leftJoin(profile, eq(profile.userId, decision.deciderId))
    .where(eq(decision.organizationId, spaceId))
    .orderBy(decision.taskId, desc(decision.version))

export const waitingDecision = async (spaceId: string, taskId: string, epoch: number) => {
  const rows = await db
    .select({ id: decision.id, userId: activeMembership.userId })
    .from(decision)
    .innerJoin(activeMembership, currentDecider)
    .where(and(topic(spaceId, taskId), waiting, eq(decision.epoch, epoch)))
  return rows.at(0)
}

export const currentDecision = async (spaceId: string, taskId: string): Promise<Decision | undefined> => {
  const [row] = await decisionHistory(spaceId, taskId)
  return row
}

const contactOf = async (spaceId: string, side: Side): Promise<string | null> => {
  const [contact] = await db
    .select({ userId: activeMembership.userId })
    .from(activeMembership)
    .innerJoin(profile, eq(profile.userId, activeMembership.userId))
    .where(contactIn(spaceId, side))
    .orderBy(activeMembership.joinedAt)
    .limit(1)
  return contact?.userId ?? null
}

const current = async (actor: SpaceActor, id: string) => {
  const root = await readableRoot(id, await actor.shared.live())
  ensure(root && root.channel === actor.shared.space.path, 'decision_stale')
  return taskRootOf(root)
}

type DecisionRequest = Pick<DecisionRow, 'question' | 'consequence' | 'side' | 'epoch'> & { replaces?: number }

const PROPOSED = ['question', 'consequence', 'side', 'deciderId'] as const
type Proposal = Pick<DecisionRow, (typeof PROPOSED)[number]>

const asksTheSame = (actor: SpaceActor, last: DecisionRow, proposal: Proposal) =>
  last.requestedBy === actor.profile && PROPOSED.every((field) => last[field] === proposal[field])

const stillApplies = (last: DecisionRow, root: TaskRoot) => {
  if (!isOpenDecision(last.status) || last.expiresAt <= new Date()) {
    return false
  }
  const beingPrepared =
    last.status === 'preparing' && last.fingerprint === fingerprint(root) && (last.epoch === root.task.epoch || awaits(root))
  return beingPrepared || matches(last, root)
}

const assertMayPropose = (actor: SpaceActor, root: TaskRoot, last: DecisionRow | undefined, { epoch, replaces }: DecisionRequest) => {
  ensure(root.task.epoch === epoch && taskAssignee(root) === actor.profile, 'decision_stale')
  if (root.task.state === 'blocked') {
    const replaceable = last?.requestedBy === actor.profile && last.status !== 'answered' && last.status !== 'resumed'
    ensure(replaceable && replaces === last.version && mayRevise(actor, root), 'decision_stale')
  } else {
    ensure(holdsClaim(actor, root), 'request_not_held')
  }
}

const prepareDecision = async (actor: SpaceActor, root: TaskRoot, input: DecisionRequest, proposal: Proposal): Promise<DecisionRow> => {
  const { space } = actor.shared
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${space.id}:${root.id}`},0))`)
    const rows = await tx.select().from(decision).where(topic(space.id, root.id)).orderBy(desc(decision.version)).limit(1).for('update')
    const last = rows.at(0)
    if (last && asksTheSame(actor, last, proposal) && stillApplies(last, root)) {
      return last
    }
    assertMayPropose(actor, root, last, input)
    if (last && isOpenDecision(last.status)) {
      await tx.update(decision).set({ status: 'superseded' }).where(eq(decision.id, last.id))
    }
    const [created] = await tx
      .insert(decision)
      .values({
        ...proposal,
        id: randomUUID(),
        organizationId: space.id,
        taskId: root.id,
        version: (last?.version ?? 0) + 1,
        epoch: root.task.epoch,
        fingerprint: fingerprint(root),
        requestedBy: actor.profile,
        status: 'preparing',
        expiresAt: new Date(Date.now() + DECISION_TTL_MS),
      })
      .returning()
    return created
  })
}

const blockForDecision = async (actor: SpaceActor, root: TaskRoot, prepared: DecisionRow): Promise<TaskRoot> => {
  ensure(root.task.epoch === prepared.epoch && holdsClaim(actor, root) && fingerprint(root) === prepared.fingerprint, 'decision_stale')
  const blocked = await blockTask(actor, root, { reason: 'In attesa del referente.', epoch: prepared.epoch, kind: AWAITING_APPROVAL })
  return taskRootOf(blocked.task)
}

const openDecision = async (actor: SpaceActor, prepared: DecisionRow): Promise<TaskRoot> => {
  const found = await current(actor, prepared.taskId)
  const root = found.task.state === 'blocked' ? found : await blockForDecision(actor, found, prepared)
  ensure(awaits(root) && taskAssignee(root) === actor.profile && prepared.fingerprint === fingerprint(root), 'decision_stale')
  await db
    .update(decision)
    .set({ status: 'waiting', epoch: root.task.epoch })
    .where(and(eq(decision.id, prepared.id), eq(decision.status, 'preparing')))
  return root
}

const postProposal = async (actor: SpaceActor, root: TaskRoot, asked: Decision): Promise<boolean> => {
  const note =
    asked.handle === null
      ? `Decisione v${asked.version} sospesa. Manca il referente.`
      : `@${asked.handle} nuova proposta da valutare · v${asked.version}.`
  await assertTaskAccess(actor, root.channel)
  try {
    await actor.board.reply(root.id, { id: `proposal-${asked.id}`, text: await actor.writeText(root.channel, note), noSync: true })
    return true
  } catch (error) {
    console.error('[t-board] decision notice not confirmed:', error)
    return false
  }
}

export const requestDecision = async (
  actor: SpaceActor,
  root: TaskRoot,
  input: DecisionRequest
): Promise<{ decision: Decision; notified: boolean }> => {
  const { space } = actor.shared
  const question = input.question.trim()
  const consequence = input.consequence.trim()
  ensure(
    [question, consequence].every((text) => text !== '' && text.length <= MAX_DECISION_TEXT),
    'question_invalid'
  )
  await assertTaskAccess(actor, root.channel)
  await actor.writeText(root.channel, question)
  const deciderId = await contactOf(space.id, input.side)
  const prepared = await prepareDecision(actor, root, input, { question, consequence, side: input.side, deciderId })
  const latest = prepared.status === 'preparing' ? await openDecision(actor, prepared) : root
  const asked = await currentDecision(space.id, root.id)
  ensure(asked?.version === prepared.version, 'decision_stale')
  await actor.taskChanged({ before: root, after: latest })
  const announced = asked.status !== 'waiting' || (asked.version === 1 && asked.handle !== null)
  return { decision: asked, notified: announced || (await postProposal(actor, root, asked)) }
}

export const answerDecision = async (actor: HumanActor, id: string, version: number, choice: string, detail: string) => {
  demand(actsInPerson(actor) && isChoice(choice), wrongPerson)
  const answer = detail.trim()
  demand(
    (choice === 'accept' || answer !== '') && answer.length <= MAX_DECISION_TEXT,
    `Indica i limiti o le modifiche richieste, entro ${MAX_DECISION_TEXT} caratteri.`
  )
  const rows = await db.select().from(decision).where(addressedTo(actor, id))
  const row = rows.at(0)
  demand(row, wrongPerson)
  await actor.writeText(actor.shared.space.path, answer)
  ensure(row.version === version && row.status === 'waiting' && matches(row, await current(actor, row.taskId)), 'decision_stale')
  const { rowCount } = await db
    .update(decision)
    .set({ status: 'answered', answer, choice, decidedAt: new Date() })
    .where(and(addressedTo(actor, id), waiting, validContact))
  ensure(rowCount === 1, 'decision_stale')
  return await deliverDecision(actor, id)
}

const isRefusal = (error: unknown) => error instanceof UserError || error instanceof RefusalError || Boolean(asBoardError(error))

const outcomeOfAnotherDelivery = async (reader: Database, id: string) => {
  const [{ status }] = await reader.select({ status: decision.status }).from(decision).where(eq(decision.id, id))
  return CLOSED_DECISIONS.find((closed) => closed === status) ?? 'answered'
}

const resumeWhileTheAnswerStands = async (actor: HumanActor, row: DecisionRow, root: TaskRoot) =>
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
      .where(and(answered(row.id), validContact))
      .for('update')
    if (standing.length === 0) {
      return await outcomeOfAnotherDelivery(tx, row.id)
    }
    await resumeTask(actor, root)
    await tx.update(decision).set({ status: 'resumed' }).where(eq(decision.id, row.id))
    return 'resumed' as const
  })

export const deliverDecision = async (actor: HumanActor, id: string) => {
  demand(actsInPerson(actor), wrongPerson)
  const [row] = await db
    .select()
    .from(decision)
    .where(and(addressedTo(actor, id), answered(id), validContact))
  ensure(row?.choice !== null && row?.choice !== undefined, 'decision_stale')
  const finish = async (status: (typeof CLOSED_DECISIONS)[number]) => {
    const { rowCount } = await db.update(decision).set({ status }).where(answered(id))
    return rowCount === 1 ? status : await outcomeOfAnotherDelivery(db, id)
  }
  const finishMoved = async (root: TaskRoot) => {
    if (['blocked', 'canceled'].includes(root.task.state) || row.choice === 'revise' || fingerprint(root) !== row.fingerprint) {
      return await finish('superseded')
    }
    const [saved] = await db.select({ replyId: decision.replyId }).from(decision).where(eq(decision.id, id))
    const receipt = saved.replyId === null ? null : await actor.board.thread(saved.replyId, { limit: 1 })
    return await finish(receipt?.message.id === row.taskId ? 'resumed' : 'superseded')
  }
  try {
    const root = await current(actor, row.taskId)
    if (!matches(row, root)) {
      return await finishMoved(root)
    }
    const note = row.answer === null || row.answer === '' ? '' : ` — ${row.answer}`
    const text = `Decisione v${row.version} · ${row.question}\n${CHOICES[row.choice].posted}${note}`
    const reply = await actor.board.reply(row.taskId, {
      id: `decision-${id}`,
      text: await actor.writeText(root.channel, text),
      noSync: true,
    })
    const { rowCount } = await db
      .update(decision)
      .set({ replyId: reply.id })
      .where(and(answered(id), validContact))
    if (rowCount !== 1) {
      return await outcomeOfAnotherDelivery(db, id)
    }
    if (row.choice === 'revise') {
      return await finish('revision')
    }
    const latest = await current(actor, row.taskId)
    if (!matches(row, latest)) {
      return await finishMoved(latest)
    }
    return await resumeWhileTheAnswerStands(actor, row, latest)
  } catch (error) {
    if (!isRefusal(error)) {
      console.error('[t-board] decision saved but not delivered:', error)
    }
    return 'answered' as const
  }
}

export const withdrawDecisions = async (writer: Database, spaceId: string, field: 'taskId' | 'side' | 'deciderId', value: string) => {
  await writer
    .update(decision)
    .set({ status: 'superseded' })
    .where(and(eq(decision.organizationId, spaceId), inArray(decision.status, OPEN_DECISIONS), eq(decision[field], value)))
}
