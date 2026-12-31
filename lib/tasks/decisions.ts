import { createHash, randomUUID } from 'node:crypto'

import type { Board, MessageView } from '@vercel/board'
import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'

import { readableChannel } from '../channels/visibility'
import type { Database } from '../db/database'
import { profile, spaceDecision as decision } from '../db/schema'
import { isShared, SIDES } from '../spaces/identity'
import type { Side } from '../spaces/identity'
import { activeMembership, contactOf } from '../spaces/membership'
import type { Contact } from '../spaces/membership'
import { isOpenDecision, OPEN_DECISIONS } from './decision-state'
import { expectedResult } from './expected-result'
import { DECISION_TTL_MS, MAX_DECISION_TEXT } from './limits'
import { TaskRefusalError } from './outcomes'
import type { TaskRefusalCode } from './outcomes'
import { isFrozen, isStopped, isTaskRoot, taskAssignee } from './permissions'
import type { TaskRoot } from './permissions'
import { currentTask } from './state'

type DecisionRow = typeof decision.$inferSelect
export type Decision = DecisionRow & { handle: string }

const refuse: (code: TaskRefusalCode) => never = (code) => {
  throw new TaskRefusalError(code)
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

export const isAsProposed = (row: DecisionRow, root: TaskRoot): boolean => row.fingerprint === fingerprint(root)

export const matchesProposal = (row: DecisionRow, root: TaskRoot): boolean =>
  isStopped(root) && row.epoch === root.task.epoch && isAsProposed(row, root)

const topic = (spaceId: string, task: string) => and(eq(decision.organizationId, spaceId), eq(decision.taskId, task))

const columns = { record: decision, handle: profile.handle }
const withHandle = ({ record, handle }: { record: DecisionRow; handle: string }): Decision => ({ ...record, handle })

export const decisionHistory = async (db: Database, spaceId: string, taskId: string): Promise<Decision[]> => {
  const rows = await db
    .select(columns)
    .from(decision)
    .innerJoin(profile, eq(profile.userId, decision.deciderId))
    .where(topic(spaceId, taskId))
    .orderBy(desc(decision.version))
  return rows.map(withHandle)
}

export const latestDecisions = async (db: Database, spaceId: string, taskIds?: string[]): Promise<ReadonlyMap<string, Decision>> => {
  if (taskIds?.length === 0) {
    return new Map()
  }
  const rows = await db
    .selectDistinctOn([decision.taskId], columns)
    .from(decision)
    .innerJoin(profile, eq(profile.userId, decision.deciderId))
    .where(and(eq(decision.organizationId, spaceId), taskIds && inArray(decision.taskId, taskIds)))
    .orderBy(decision.taskId, desc(decision.version))
  return new Map(rows.map((row) => [row.record.taskId, withHandle(row)]))
}

export const currentDecision = async (db: Database, spaceId: string, taskId: string): Promise<Decision | undefined> => {
  const [row] = await decisionHistory(db, spaceId, taskId)
  return row
}

export const decisionReceipt = async (db: Database, messageId: string): Promise<DecisionRow | undefined> => {
  const [row] = await db.select().from(decision).where(eq(decision.replyId, messageId))
  return row
}

export const isUnderEvaluation = async (db: Database, spaceId: string, message: MessageView): Promise<boolean> =>
  isTaskRoot(message) && isStopped(message) && isFrozen(message, await currentDecision(db, spaceId, message.id))

export interface DecisionSide {
  side: Side
  contact: Contact | null
  reads: boolean
}

export const decisionSides = async (db: Database, spaceId: string, channel: string): Promise<DecisionSide[]> => {
  const sides: readonly Side[] = isShared(spaceId) ? SIDES : ['team']
  return await Promise.all(
    sides.map(async (side) => {
      const contact = await contactOf(db, spaceId, side)
      const channelRead = contact && (await readableChannel(db, channel, contact.userId, { organizationId: spaceId }))
      return { side, contact, reads: channelRead !== null }
    })
  )
}

export const validContact = exists(
  new QueryBuilder()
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

export interface Asker {
  db: Database
  board: Board
  spaceId: string
  profile: string
  mine: (author: string) => boolean
  holds: (root: TaskRoot) => boolean
  hold: (root: TaskRoot) => Promise<unknown>
  writeText: (channel: string, text: string) => Promise<string>
}

export interface Proposal {
  epoch: number
  question: string
  consequence: string
  side: Side
  replaces?: number
}

type AddressedProposal = Proposal & { deciderId: string }

const validProposal = (input: Proposal): Proposal => {
  const question = input.question.trim()
  const consequence = input.consequence.trim()
  if (!question || !consequence || question.length > MAX_DECISION_TEXT || consequence.length > MAX_DECISION_TEXT) {
    refuse('question_invalid')
  }
  return { ...input, question, consequence }
}

const asksTheSame = ({ mine }: Asker, last: DecisionRow, request: AddressedProposal) =>
  mine(last.requestedBy) &&
  last.question === request.question &&
  last.consequence === request.consequence &&
  last.side === request.side &&
  last.deciderId === request.deciderId

const stillApplies = (last: DecisionRow, root: TaskRoot) => {
  if (!isOpenDecision(last.status) || last.expiresAt <= new Date()) {
    return false
  }
  const beingPrepared = last.status === 'preparing' && isAsProposed(last, root) && (last.epoch === root.task.epoch || isStopped(root))
  return beingPrepared || matchesProposal(last, root)
}

const SETTLED = new Set(['answered', 'resumed', 'withdrawn'])

const mayReplace = ({ mine }: Asker, root: TaskRoot, last: DecisionRow | undefined, replaces: number | undefined) =>
  last !== undefined && mine(last.requestedBy) && !SETTLED.has(last.status) && replaces === last.version && isStopped(root)

const assertMayAsk = (asker: Asker, root: TaskRoot, last: DecisionRow | undefined, { epoch, replaces }: AddressedProposal) => {
  if (root.task.epoch !== epoch) {
    refuse('decision_stale')
  }
  if (root.task.state === 'blocked') {
    if (!mayReplace(asker, root, last, replaces)) {
      refuse('decision_stale')
    }
  } else if (!asker.holds(root)) {
    refuse('claim_not_held')
  }
}

const lockTask = async (tx: Pick<Database, 'execute'>, spaceId: string, taskId: string) => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${spaceId}:${taskId}`},0))`)
}

const prepareDecision = async (asker: Asker, root: TaskRoot, request: AddressedProposal): Promise<DecisionRow> => {
  const { db, spaceId } = asker
  return await db.transaction(async (tx) => {
    await lockTask(tx, spaceId, root.id)
    const rows = await tx.select().from(decision).where(topic(spaceId, root.id)).orderBy(desc(decision.version)).limit(1).for('update')
    const last = rows.at(0)
    if (last && asksTheSame(asker, last, request) && stillApplies(last, root)) {
      return last
    }
    assertMayAsk(asker, root, last, request)
    if (last && isOpenDecision(last.status)) {
      await tx.update(decision).set({ status: 'superseded' }).where(eq(decision.id, last.id))
    }
    const [created] = await tx
      .insert(decision)
      .values({
        id: randomUUID(),
        organizationId: spaceId,
        taskId: root.id,
        version: (last?.version ?? 0) + 1,
        epoch: root.task.epoch,
        fingerprint: fingerprint(root),
        side: request.side,
        requestedBy: asker.profile,
        deciderId: request.deciderId,
        question: request.question,
        consequence: request.consequence,
        status: 'preparing',
        expiresAt: new Date(Date.now() + DECISION_TTL_MS),
      })
      .returning()
    return created
  })
}

const freshRoot = async ({ board }: Asker, id: string): Promise<TaskRoot> => {
  const { message } = await board.thread(id, { limit: 1 })
  const root = currentTask(message)
  if (root.deleted || !isTaskRoot(root)) {
    refuse('decision_stale')
  }
  return root
}

const holdForDecision = async (asker: Asker, root: TaskRoot, prepared: DecisionRow): Promise<TaskRoot> => {
  if (root.task.epoch !== prepared.epoch || !asker.holds(root) || !isAsProposed(prepared, root)) {
    refuse('decision_stale')
  }
  await asker.hold(root)
  return await freshRoot(asker, root.id)
}

const openDecision = async (asker: Asker, prepared: DecisionRow): Promise<TaskRoot> => {
  const found = await freshRoot(asker, prepared.taskId)
  const root = found.task.state === 'blocked' ? found : await holdForDecision(asker, found, prepared)
  if (!isStopped(root) || !isAsProposed(prepared, root)) {
    refuse('decision_stale')
  }
  await asker.db
    .update(decision)
    .set({ status: 'waiting', epoch: root.task.epoch, fingerprint: fingerprint(root) })
    .where(and(eq(decision.id, prepared.id), eq(decision.status, 'preparing')))
  return root
}

const postProposal = async ({ board, writeText }: Asker, root: TaskRoot, asked: Decision): Promise<boolean> => {
  const note = `@${asked.handle} your decision is needed · v${asked.version}\n${asked.question}\nIf you confirm: ${asked.consequence}`
  try {
    await board.reply(root.id, { id: `proposal-${asked.id}`, text: await writeText(root.channel, note), noSync: true })
    return true
  } catch (error) {
    console.error('[t-board] decision notice not confirmed:', error)
    return false
  }
}

const decidingContact = async ({ db, spaceId, profile: author }: Asker, channel: string, side: Side): Promise<Contact> => {
  const sides = await decisionSides(db, spaceId, channel)
  const asked = sides.find((candidate) => candidate.side === side)
  if (!asked?.contact) {
    refuse('decision_contact_missing')
  }
  if (!asked.reads) {
    refuse('decision_contact_outside')
  }
  if (asked.contact.handle === author) {
    refuse('decision_own_side')
  }
  return asked.contact
}

export const askDecision = async (
  asker: Asker,
  root: TaskRoot,
  proposal: Proposal
): Promise<{ decision: Decision; notified: boolean; root: TaskRoot }> => {
  const { db, spaceId } = asker
  const valid = validProposal(proposal)
  const { userId: deciderId } = await decidingContact(asker, root.channel, valid.side)
  const prepared = await prepareDecision(asker, root, { ...valid, deciderId })
  const latest = prepared.status === 'preparing' ? await openDecision(asker, prepared) : root
  const asked = await currentDecision(db, spaceId, root.id)
  if (!asked || asked.version !== prepared.version) {
    refuse('decision_stale')
  }
  return { decision: asked, notified: asked.status !== 'waiting' || (await postProposal(asker, latest, asked)), root: latest }
}

export const withdrawDecision = async (db: Database, team: Board, spaceId: string, taskId: string): Promise<MessageView> =>
  await db.transaction(async (tx) => {
    await lockTask(tx, spaceId, taskId)
    await tx
      .update(decision)
      .set({ status: 'withdrawn' })
      .where(and(topic(spaceId, taskId), inArray(decision.status, OPEN_DECISIONS)))
    return await team.tasks.unblock(taskId)
  })

export const closeDecisions = async (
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
