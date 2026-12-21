import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, lt, ne, notLike, or, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

import { MESSAGE_ID_PATTERN } from '../board/limits'
import type { Database } from '../db/database'
import { isUniqueViolation } from '../db/failure'
import { devAgentClaim, devAgentDispatch, devAgentThread } from '../db/schema'
import { devWorksIn } from './identity'
import { MESSAGE_TTL_MS, STALE_DELIVERY_MS, TASK_TTL_MS } from './timing'

const recordColumns = {
  id: devAgentDispatch.id,
  kind: devAgentDispatch.kind,
  adminUserId: devAgentDispatch.adminUserId,
  messageId: devAgentDispatch.messageId,
  threadId: devAgentDispatch.threadId,
  channel: devAgentDispatch.channel,
  taskEpoch: devAgentDispatch.taskEpoch,
  attempts: devAgentDispatch.attempts,
  createdAt: devAgentDispatch.createdAt,
}

type DispatchRecord = Pick<typeof devAgentDispatch.$inferSelect, keyof typeof recordColumns>

export type DeliveryAttempt = DispatchRecord & { attempt: string }
export type AttemptRef = Pick<DeliveryAttempt, 'id' | 'attempt'>

type NewDispatch = Pick<DispatchRecord, 'adminUserId' | 'messageId' | 'threadId' | 'channel'> &
  ({ kind: 'message' } | { kind: 'task'; taskEpoch: number })

export const MAX_ATTEMPTS = 3

const taskKey = (id: string, epoch: number): string => `task:${id}:${epoch}`

export const isExpired = (record: Pick<DispatchRecord, 'kind' | 'createdAt'>, now = Date.now()): boolean =>
  now - record.createdAt.getTime() > (record.kind === 'task' ? TASK_TTL_MS : MESSAGE_TTL_MS)

export const deliveryKey = (record: Pick<DispatchRecord, 'id'>): string => `t-board:dispatch:${record.id}`

const exactly = (moment: AnyPgColumn) => sql<string>`${moment}::text`
const olderThan = (moment: AnyPgColumn, ms: number) => lt(moment, sql`now() - (${ms}::int * interval '1 millisecond')`)

const isOpen = or(
  eq(devAgentDispatch.status, 'pending'),
  and(eq(devAgentDispatch.status, 'delivering'), olderThan(devAgentDispatch.lastAttemptAt, STALE_DELIVERY_MS))
)

const startedAt = ({ id, attempt }: AttemptRef) =>
  and(eq(devAgentDispatch.id, id), eq(devAgentDispatch.lastAttemptAt, sql`${attempt}::timestamptz`))

const currentAttempt = (ref: AttemptRef) => and(startedAt(ref), eq(devAgentDispatch.status, 'delivering'))

export const createDispatch = async (db: Database, input: NewDispatch): Promise<DispatchRecord | null> => {
  if (!MESSAGE_ID_PATTERN.test(input.messageId) || !MESSAGE_ID_PATTERN.test(input.threadId) || !devWorksIn(input.channel)) {
    throw new Error('invalid dispatch reference')
  }
  const taskEpoch = input.kind === 'task' ? input.taskEpoch : null
  const key = taskEpoch === null ? `message:${input.messageId}` : taskKey(input.messageId, taskEpoch)
  const { kind, adminUserId, messageId, threadId, channel } = input
  const inserted = await db
    .insert(devAgentDispatch)
    .values({ id: crypto.randomUUID(), key, kind, adminUserId, messageId, threadId, channel, taskEpoch })
    .onConflictDoNothing({ target: devAgentDispatch.key })
    .returning(recordColumns)
  const created = inserted.at(0)
  if (created) {
    return created
  }
  const [existing] = await db
    .select(recordColumns)
    .from(devAgentDispatch)
    .where(and(eq(devAgentDispatch.key, key), eq(devAgentDispatch.status, 'pending')))
  return existing ?? null
}

type ThreadAuthorization = Pick<DispatchRecord, 'threadId' | 'channel' | 'adminUserId'>

export const authorizeThread = async (db: Database, { threadId, channel, adminUserId }: ThreadAuthorization): Promise<void> => {
  if (!MESSAGE_ID_PATTERN.test(threadId) || !devWorksIn(channel)) {
    throw new Error('invalid thread reference')
  }
  await db.insert(devAgentThread).values({ threadId, channel, adminUserId }).onConflictDoNothing({ target: devAgentThread.threadId })
}

export const isThreadAuthorized = async (db: Database, input: ThreadAuthorization): Promise<boolean> => {
  const authorized = await db
    .select({ threadId: devAgentThread.threadId })
    .from(devAgentThread)
    .where(
      and(
        eq(devAgentThread.threadId, input.threadId),
        eq(devAgentThread.channel, input.channel),
        eq(devAgentThread.adminUserId, input.adminUserId)
      )
    )
  return authorized.length === 1
}

export const beginDelivery = async (db: Database, id: string): Promise<DeliveryAttempt | null> => {
  const [started] = await db
    .update(devAgentDispatch)
    .set({ status: 'delivering', attempts: sql`${devAgentDispatch.attempts} + 1`, lastAttemptAt: sql`clock_timestamp()` })
    .where(and(eq(devAgentDispatch.id, id), isOpen))
    .returning({ ...recordColumns, attempt: exactly(devAgentDispatch.lastAttemptAt) })
  return started ?? null
}

type Outcome =
  | { status: 'deferred'; note: string }
  | { status: 'pending' | 'failed'; note?: string; releasedEpoch?: number }
  | { status: 'delivered' | 'refused' | 'expired'; note?: string }

const recordOutcome = async (db: Database, attempt: DeliveryAttempt, outcome: Outcome): Promise<boolean> => {
  const deferred = outcome.status === 'deferred'
  const released = 'releasedEpoch' in outcome ? outcome.releasedEpoch : undefined
  const { rowCount } = await db
    .update(devAgentDispatch)
    .set({
      status: deferred ? 'pending' : outcome.status,
      note: outcome.note ?? null,
      key: released !== undefined && attempt.kind === 'task' ? taskKey(attempt.messageId, released) : undefined,
      taskEpoch: released,
      attempts: deferred ? sql`${devAgentDispatch.attempts} - 1` : undefined,
    })
    .where(currentAttempt(attempt))
  return rowCount === 1
}

export const finishDelivery = async (db: Database, attempt: DeliveryAttempt, outcome: Outcome): Promise<boolean> => {
  try {
    return await recordOutcome(db, attempt, outcome)
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error
    }
    await recordOutcome(db, attempt, { status: 'refused', note: 'another delivery has the task at the released epoch' })
    return false
  }
}

interface Cursor {
  id: string
  createdAt: string
}

export const openDispatches = async (db: Database, options: { limit: number; after?: Cursor | null }): Promise<Cursor[]> => {
  const { id, createdAt } = devAgentDispatch
  const { limit, after } = options
  return await db
    .select({ id, createdAt: exactly(createdAt) })
    .from(devAgentDispatch)
    .where(and(isOpen, after ? sql`(${createdAt}, ${id}) > (${after.createdAt}::timestamptz, ${after.id})` : undefined))
    .orderBy(asc(createdAt), asc(id))
    .limit(limit)
}

export const pendingForEvent = async (
  db: Database,
  channel: string,
  threadId: string,
  match: { messageId: string } | { epoch: number }
): Promise<string[]> => {
  const matching =
    'messageId' in match
      ? and(eq(devAgentDispatch.kind, 'message'), eq(devAgentDispatch.messageId, match.messageId))
      : eq(devAgentDispatch.taskEpoch, match.epoch)
  const pending = await db
    .select({ id: devAgentDispatch.id })
    .from(devAgentDispatch)
    .where(
      and(eq(devAgentDispatch.status, 'pending'), eq(devAgentDispatch.channel, channel), eq(devAgentDispatch.threadId, threadId), matching)
    )
  return pending.map(({ id }) => id)
}

export const pendingTaskDispatches = async (db: Database, channel: string): Promise<DispatchRecord[]> =>
  await db
    .select(recordColumns)
    .from(devAgentDispatch)
    .where(and(isNotNull(devAgentDispatch.taskEpoch), eq(devAgentDispatch.status, 'pending'), eq(devAgentDispatch.channel, channel)))
    .orderBy(asc(devAgentDispatch.createdAt))
    .limit(20)

export const retryTaskDispatch = async (db: Database, taskId: string, epoch: number): Promise<void> => {
  await db
    .update(devAgentDispatch)
    .set({ status: 'pending', attempts: 0, note: null, createdAt: sql`now()` })
    .where(
      and(
        eq(devAgentDispatch.key, taskKey(taskId, epoch)),
        or(
          inArray(devAgentDispatch.status, ['failed', 'expired', 'refused']),
          and(eq(devAgentDispatch.status, 'pending'), olderThan(devAgentDispatch.createdAt, TASK_TTL_MS))
        )
      )
    )
}

export const withdrawTaskDispatches = async (db: Database, taskId: string, note: string): Promise<void> => {
  const { id, key, kind, status, taskEpoch, threadId } = devAgentDispatch
  await db
    .update(devAgentDispatch)
    .set({ status: 'refused', note, key: sql`case when ${kind} = 'task' then 'withdrawn:' || ${id} else ${key} end` })
    .where(and(eq(threadId, taskId), isNotNull(taskEpoch), ne(status, 'delivered'), notLike(key, 'withdrawn:%')))
  await db.delete(devAgentClaim).where(eq(devAgentClaim.taskId, taskId))
}

export const bindTaskResume = async (db: Database, dispatch: AttemptRef, epoch: number): Promise<boolean> => {
  const { kind, taskEpoch } = devAgentDispatch
  const { rowCount } = await db
    .update(devAgentDispatch)
    .set({ taskEpoch: epoch })
    .where(and(currentAttempt(dispatch), eq(kind, 'message'), or(isNull(taskEpoch), eq(taskEpoch, epoch))))
  return rowCount === 1
}

export const setThinking = async (db: Database, attempt: AttemptRef, messageId: string): Promise<boolean> => {
  const { id, thinkingMessageId } = devAgentDispatch
  const active = db
    .$with('active')
    .as(db.update(devAgentDispatch).set({ thinkingMessageId: messageId }).where(currentAttempt(attempt)).returning({ id }))
  const retired = db.$with('retired').as(
    db
      .update(devAgentDispatch)
      .set({ thinkingMessageId: null })
      .where(and(ne(id, attempt.id), eq(thinkingMessageId, messageId), exists(db.select().from(active))))
  )
  const shown = await db.with(active, retired).select().from(active)
  return shown.length === 1
}

type Indicator = AttemptRef & { messageId: string }

export const pendingIndicators = async (db: Database, scope: AttemptRef | { olderThanMs: number }): Promise<Indicator[]> => {
  const { id, lastAttemptAt, thinkingMessageId } = devAgentDispatch
  return await db
    .select({ id, attempt: exactly(lastAttemptAt), messageId: sql<string>`${thinkingMessageId}` })
    .from(devAgentDispatch)
    .where(and(isNotNull(thinkingMessageId), 'id' in scope ? startedAt(scope) : olderThan(lastAttemptAt, scope.olderThanMs)))
}

export const clearIndicator = async (db: Database, indicator: Indicator): Promise<void> => {
  await db
    .update(devAgentDispatch)
    .set({ thinkingMessageId: null })
    .where(and(startedAt(indicator), eq(devAgentDispatch.thinkingMessageId, indicator.messageId)))
}

export type ClaimRecord = typeof devAgentClaim.$inferSelect

const proposed = (column: AnyPgColumn) => sql`excluded.${sql.identifier(column.name)}`

export const saveClaim = async (db: Database, claim: ClaimRecord, attempt: AttemptRef): Promise<boolean> => {
  const { taskId, epoch, token, until } = devAgentClaim
  const { rowCount } = await db
    .insert(devAgentClaim)
    .select(
      db
        .select({
          taskId: sql<string>`${claim.taskId}`.as('taskId'),
          epoch: sql<number>`${claim.epoch}::int`.as('epoch'),
          token: sql<string>`${claim.token}`.as('token'),
          until: sql<Date>`${sql.param(claim.until, until)}::timestamptz`.as('until'),
        })
        .from(devAgentDispatch)
        .where(and(currentAttempt(attempt), eq(devAgentDispatch.threadId, claim.taskId)))
        .for('update')
    )
    .onConflictDoUpdate({
      target: taskId,
      set: { epoch: proposed(epoch), token: proposed(token), until: proposed(until) },
      setWhere: gt(proposed(epoch), epoch),
    })
  return rowCount === 1
}

export const replaceExpiredClaim = async (db: Database, previous: ClaimRecord, next: ClaimRecord): Promise<boolean> => {
  const { rowCount } = await db
    .update(devAgentClaim)
    .set({ epoch: next.epoch, token: next.token, until: next.until })
    .where(and(eq(devAgentClaim.taskId, previous.taskId), eq(devAgentClaim.epoch, previous.epoch), eq(devAgentClaim.token, previous.token)))
  return rowCount === 1
}

export const claimForTask = async (db: Database, taskId: string): Promise<ClaimRecord | null> => {
  const [claim] = await db.select().from(devAgentClaim).where(eq(devAgentClaim.taskId, taskId))
  return claim ?? null
}

const claimAt = ({ taskId, epoch }: Pick<ClaimRecord, 'taskId' | 'epoch'>) =>
  and(eq(devAgentClaim.taskId, taskId), eq(devAgentClaim.epoch, epoch))

export const renewedClaim = async (db: Database, claim: Pick<ClaimRecord, 'taskId' | 'epoch'>, until: Date): Promise<void> => {
  await db
    .update(devAgentClaim)
    .set({ until: sql`greatest(${devAgentClaim.until}, ${sql.param(until, devAgentClaim.until)})` })
    .where(claimAt(claim))
}

export const dropClaim = async (db: Database, taskId: string, epoch: number): Promise<boolean> => {
  const { rowCount } = await db.delete(devAgentClaim).where(claimAt({ taskId, epoch }))
  return rowCount === 1
}
