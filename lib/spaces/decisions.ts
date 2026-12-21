import 'server-only'
import { createHash, randomUUID } from 'node:crypto'

import { and, desc, eq, exists, gt, inArray, sql } from 'drizzle-orm'

import { asBoardError } from '@/lib/board/errors'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { organization, profile, spaceDecision as decision, user } from '@/lib/db/schema'
import { assertTaskAccess, blockTask, resumeTask, taskRootOf } from '@/lib/tasks/commands'
import { TaskRefusalError } from '@/lib/tasks/outcomes'
import { actsInPerson, holdsClaim, mayRevise, taskAssignee } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { AWAITING_APPROVAL } from '@/lib/tasks/state'

import type { HumanActor, SpaceActor } from './actor'
import { CHOICES, CLOSED_DECISIONS, isChoice, isOpenDecision, OPEN_DECISIONS } from './decision-state'
import { expectedResult } from './expected-result'
import type { Side } from './identity'
import { DECISION_TTL_MS, MAX_DECISION_TEXT } from './limits'
import { activeMembership, contactOf } from './membership'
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

const validContact = exists(
  db
    .select({ userId: activeMembership.userId })
    .from(activeMembership)
    .where(
      and(
        eq(activeMembership.status, 'active'),
        eq(activeMembership.id, decision.organizationId),
        eq(activeMembership.userId, decision.deciderId),
        eq(activeMembership.side, decision.side),
        activeMembership.contact
      )
    )
)

const current = async (actor: SpaceActor, id: string) => {
  const root = await readableRoot(id, await actor.shared.live())
  if (!root || root.channel !== actor.shared.space.path) {
    refuse('decision_stale')
  }
  return taskRootOf(root)
}

interface DecisionRequest {
  epoch: number
  question: string
  consequence: string
  side: Side
  replaces?: number
}

type Proposal = DecisionRequest & { deciderId: string | null }

const validRequest = (input: DecisionRequest): DecisionRequest => {
  const question = input.question.trim()
  const consequence = input.consequence.trim()
  if (!question || !consequence || question.length > MAX_DECISION_TEXT || consequence.length > MAX_DECISION_TEXT) {
    refuse('question_invalid')
  }
  return { ...input, question, consequence }
}

const asksTheSame = (actor: SpaceActor, last: DecisionRow, proposal: Proposal) =>
  last.requestedBy === actor.profile &&
  last.question === proposal.question &&
  last.consequence === proposal.consequence &&
  last.side === proposal.side &&
  last.deciderId === proposal.deciderId

const stillApplies = (last: DecisionRow, root: TaskRoot) => {
  if (!isOpenDecision(last.status) || last.expiresAt <= new Date()) {
    return false
  }
  const beingPrepared =
    last.status === 'preparing' && last.fingerprint === fingerprint(root) && (last.epoch === root.task.epoch || awaits(root))
  return beingPrepared || matches(last, root)
}

const mayReplace = (actor: SpaceActor, root: TaskRoot, last: DecisionRow | undefined, replaces: number | undefined) =>
  last !== undefined &&
  last.requestedBy === actor.profile &&
  last.status !== 'answered' &&
  last.status !== 'resumed' &&
  replaces === last.version &&
  mayRevise(actor, root)

const assertMayPropose = (actor: SpaceActor, root: TaskRoot, last: DecisionRow | undefined, { epoch, replaces }: Proposal) => {
  if (root.task.epoch !== epoch || taskAssignee(root) !== actor.profile) {
    refuse('decision_stale')
  }
  if (root.task.state === 'blocked') {
    if (!mayReplace(actor, root, last, replaces)) {
      refuse('decision_stale')
    }
  } else if (!holdsClaim(actor, root)) {
    refuse('claim_not_held')
  }
}

const prepareDecision = async (actor: SpaceActor, root: TaskRoot, proposal: Proposal): Promise<DecisionRow> => {
  const { space } = actor.shared
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${space.id}:${root.id}`},0))`)
    const rows = await tx.select().from(decision).where(topic(space.id, root.id)).orderBy(desc(decision.version)).limit(1).for('update')
    const last = rows.at(0)
    if (last && asksTheSame(actor, last, proposal) && stillApplies(last, root)) {
      return last
    }
    assertMayPropose(actor, root, last, proposal)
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
        side: proposal.side,
        requestedBy: actor.profile,
        deciderId: proposal.deciderId,
        question: proposal.question,
        consequence: proposal.consequence,
        status: 'preparing',
        expiresAt: new Date(Date.now() + DECISION_TTL_MS),
      })
      .returning()
    return created
  })
}

const blockForDecision = async (actor: SpaceActor, root: TaskRoot, prepared: DecisionRow): Promise<TaskRoot> => {
  if (root.task.epoch !== prepared.epoch || !holdsClaim(actor, root) || fingerprint(root) !== prepared.fingerprint) {
    refuse('decision_stale')
  }
  const blocked = await blockTask(actor, root, { reason: 'In attesa del referente.', epoch: prepared.epoch, kind: AWAITING_APPROVAL })
  return taskRootOf(blocked.task)
}

const openDecision = async (actor: SpaceActor, prepared: DecisionRow): Promise<TaskRoot> => {
  const found = await current(actor, prepared.taskId)
  const root = found.task.state === 'blocked' ? found : await blockForDecision(actor, found, prepared)
  if (!awaits(root) || taskAssignee(root) !== actor.profile || prepared.fingerprint !== fingerprint(root)) {
    refuse('decision_stale')
  }
  await db
    .update(decision)
    .set({ status: 'waiting', epoch: root.task.epoch, fingerprint: fingerprint(root) })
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
  const request = validRequest(input)
  await assertTaskAccess(actor, root.channel)
  await actor.writeText(root.channel, request.question)
  const deciderId = await contactOf(db, space.id, request.side)
  const prepared = await prepareDecision(actor, root, { ...request, deciderId })
  const latest = prepared.status === 'preparing' ? await openDecision(actor, prepared) : root
  const asked = await currentDecision(space.id, root.id)
  if (!asked || asked.version !== prepared.version) {
    refuse('decision_stale')
  }
  await actor.taskChanged({ before: root, after: latest })
  if (asked.status !== 'waiting' || (asked.version === 1 && asked.handle !== null)) {
    return { decision: asked, notified: true }
  }
  return { decision: asked, notified: await postProposal(actor, root, asked) }
}

export const answerDecision = async (actor: HumanActor, id: string, version: number, choice: string, detail: string) => {
  if (!actsInPerson(actor) || !isChoice(choice)) {
    throw new SpaceError(wrongPerson)
  }
  const answer = detail.trim()
  if ((choice !== 'accept' && !answer) || answer.length > MAX_DECISION_TEXT) {
    throw new SpaceError(`Indica i limiti o le modifiche richieste, entro ${MAX_DECISION_TEXT} caratteri.`)
  }
  const rows = await db
    .select()
    .from(decision)
    .where(and(eq(decision.id, id), eq(decision.organizationId, actor.shared.space.id)))
  const row = rows.at(0)
  if (!row || row.deciderId !== actor.person.userId) {
    throw new SpaceError(wrongPerson)
  }
  await actor.writeText(actor.shared.space.path, answer)
  if (row.version !== version || row.status !== 'waiting' || !matches(row, await current(actor, row.taskId))) {
    refuse('decision_stale')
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
    refuse('decision_stale')
  }
  return await deliverDecision(actor, id)
}

const isRefusal = (error: unknown) =>
  error instanceof SpaceError || error instanceof SpaceRefusalError || error instanceof TaskRefusalError || Boolean(asBoardError(error))

const outcomeOfAnotherDelivery = async (reader: Database, row: DecisionRow) => {
  const [{ status }] = await reader.select({ status: decision.status }).from(decision).where(eq(decision.id, row.id))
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
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered'), validContact))
      .for('update')
    if (standing.length === 0) {
      return await outcomeOfAnotherDelivery(tx, row)
    }
    await resumeTask(actor, root)
    await tx.update(decision).set({ status: 'resumed' }).where(eq(decision.id, row.id))
    return 'resumed' as const
  })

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
  const finish = async (status: (typeof CLOSED_DECISIONS)[number]) => {
    const { rowCount } = await db
      .update(decision)
      .set({ status })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered')))
    return rowCount === 1 ? status : await outcomeOfAnotherDelivery(db, row)
  }
  const finishMoved = async (root: TaskRoot) => {
    if (['blocked', 'canceled'].includes(root.task.state) || row.choice === 'revise' || fingerprint(root) !== row.fingerprint) {
      return await finish('superseded')
    }
    const [saved] = await db.select({ replyId: decision.replyId }).from(decision).where(eq(decision.id, row.id))
    const receipt = saved.replyId === null ? null : await actor.board.thread(saved.replyId, { limit: 1 })
    return await finish(receipt?.message.id === row.taskId ? 'resumed' : 'superseded')
  }
  try {
    const root = await current(actor, row.taskId)
    const key = `decision-${row.id}`
    if (!matches(row, root)) {
      return await finishMoved(root)
    }
    const note = row.answer === null || row.answer === '' ? '' : ` — ${row.answer}`
    const text = `Decisione v${row.version} · ${row.question}\n${CHOICES[row.choice].posted}${note}`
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

export const withdrawDecisions = async (
  writer: Database,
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
        taskId === undefined ? undefined : eq(decision.taskId, taskId),
        side ? eq(decision.side, side) : undefined,
        deciderId === undefined ? undefined : eq(decision.deciderId, deciderId)
      )
    )
}
