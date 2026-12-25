import { and, asc, eq, getTableColumns, inArray, isNotNull, isNull, lt, ne, notLike, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

import { MESSAGE_ID_PATTERN } from '../board/limits'
import { isInternalChannel } from '../channels/policy'
import type { Database } from '../db/database'
import { isUniqueViolation } from '../db/failure'
import { devAgentClaim, devAgentDispatch, devAgentThread } from '../db/schema'
import { MESSAGE_TTL_MS, STALE_DELIVERY_MS, TASK_TTL_MS } from './timing'

type DispatchRecord = typeof devAgentDispatch.$inferSelect

export type DeliveryAttempt = DispatchRecord & { attempt: string }
export type AttemptRef = Pick<DeliveryAttempt, 'id' | 'attempt'>

type ThreadAuthorization = Pick<DispatchRecord, 'threadId' | 'channel' | 'adminUserId'>
type NewDispatch = ThreadAuthorization & { messageId: string } & ({ kind: 'message' } | { kind: 'task'; taskEpoch: number })

const taskKey = (id: string, epoch: number): string => `task:${id}:${epoch}`

export const isExpired = (record: Pick<DispatchRecord, 'kind' | 'createdAt'>, now = Date.now()): boolean =>
  now - record.createdAt.getTime() > (record.kind === 'task' ? TASK_TTL_MS : MESSAGE_TTL_MS)

export const deliveryKey = (record: Pick<DispatchRecord, 'id'>): string => `t-board:dispatch:${record.id}`

const olderThan = (moment: AnyPgColumn, ms: number) => lt(moment, sql`now() - (${ms}::int * interval '1 millisecond')`)

const isPending = eq(devAgentDispatch.status, 'pending')
const isDelivering = eq(devAgentDispatch.status, 'delivering')
const isOpen = or(isPending, and(isDelivering, olderThan(devAgentDispatch.lastAttemptAt, STALE_DELIVERY_MS)))

const currentAttempt = ({ id, attempt }: AttemptRef) =>
  and(eq(devAgentDispatch.id, id), eq(devAgentDispatch.lastAttemptAt, sql`${attempt}::timestamptz`), isDelivering)

export const createDispatch = async (db: Database, input: NewDispatch): Promise<DispatchRecord | null> => {
  if (!MESSAGE_ID_PATTERN.test(input.messageId) || !MESSAGE_ID_PATTERN.test(input.threadId) || !isInternalChannel(input.channel)) {
    throw new Error('invalid dispatch reference')
  }
  const key = input.kind === 'task' ? taskKey(input.messageId, input.taskEpoch) : `message:${input.messageId}`
  const [record] = await db
    .insert(devAgentDispatch)
    .values({ ...input, id: crypto.randomUUID(), key })
    .onConflictDoUpdate({ target: devAgentDispatch.key, set: { key }, setWhere: isPending })
    .returning()
  return record ?? null
}

export const authorizeThread = async (db: Database, { threadId, channel, adminUserId }: ThreadAuthorization): Promise<void> => {
  if (!MESSAGE_ID_PATTERN.test(threadId) || !isInternalChannel(channel)) {
    throw new Error('invalid thread reference')
  }
  await db.insert(devAgentThread).values({ threadId, channel, adminUserId }).onConflictDoNothing({ target: devAgentThread.threadId })
}

export const isThreadAuthorized = async (db: Database, { threadId, channel, adminUserId }: ThreadAuthorization): Promise<boolean> => {
  const authorized = await db.$count(
    devAgentThread,
    and(eq(devAgentThread.threadId, threadId), eq(devAgentThread.channel, channel), eq(devAgentThread.adminUserId, adminUserId))
  )
  return authorized === 1
}

export const beginDelivery = async (db: Database, id: string): Promise<DeliveryAttempt | null> => {
  const [started] = await db
    .update(devAgentDispatch)
    .set({ status: 'delivering', attempts: sql`${devAgentDispatch.attempts} + 1`, lastAttemptAt: sql`clock_timestamp()` })
    .where(and(eq(devAgentDispatch.id, id), isOpen))
    .returning({ ...getTableColumns(devAgentDispatch), attempt: sql<string>`${devAgentDispatch.lastAttemptAt}::text` })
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

const oldestWhere = async (db: Database, condition: SQL | undefined, limit = 500): Promise<DispatchRecord[]> =>
  await db.select().from(devAgentDispatch).where(condition).orderBy(asc(devAgentDispatch.createdAt), asc(devAgentDispatch.id)).limit(limit)

export const openDispatches = async (db: Database): Promise<DispatchRecord[]> => await oldestWhere(db, isOpen)

export const pendingTaskDispatches = async (db: Database, channel: string): Promise<DispatchRecord[]> =>
  await oldestWhere(db, and(isPending, eq(devAgentDispatch.channel, channel), isNotNull(devAgentDispatch.taskEpoch)), 20)

export const pendingForEvent = async (
  db: Database,
  channel: string,
  threadId: string,
  match: { messageId: string } | { epoch: number }
): Promise<DispatchRecord[]> => {
  const { kind, messageId, taskEpoch } = devAgentDispatch
  const matching = 'messageId' in match ? and(eq(kind, 'message'), eq(messageId, match.messageId)) : eq(taskEpoch, match.epoch)
  return await oldestWhere(db, and(isPending, eq(devAgentDispatch.channel, channel), eq(devAgentDispatch.threadId, threadId), matching))
}

export const retryTaskDispatch = async (db: Database, taskId: string, epoch: number): Promise<void> => {
  const { key, status, createdAt } = devAgentDispatch
  const mayRestart = or(inArray(status, ['failed', 'expired', 'refused']), and(isPending, olderThan(createdAt, TASK_TTL_MS)))
  await db
    .update(devAgentDispatch)
    .set({ status: 'pending', attempts: 0, note: null, createdAt: sql`now()` })
    .where(and(eq(key, taskKey(taskId, epoch)), mayRestart))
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

export const isCurrentAttempt = async (db: Database, attempt: AttemptRef): Promise<boolean> =>
  (await db.$count(devAgentDispatch, currentAttempt(attempt))) === 1

export type ClaimRecord = typeof devAgentClaim.$inferSelect
type ClaimRef = Pick<ClaimRecord, 'taskId' | 'epoch'>

const claimAt = ({ taskId, epoch }: ClaimRef) => and(eq(devAgentClaim.taskId, taskId), eq(devAgentClaim.epoch, epoch))

export const saveClaim = async (db: Database, claim: ClaimRecord, attempt: AttemptRef): Promise<boolean> => {
  const { rowCount } = await db
    .insert(devAgentClaim)
    .select(
      db
        .select({
          taskId: sql<string>`${claim.taskId}`.as('taskId'),
          epoch: sql<number>`${claim.epoch}::int`.as('epoch'),
          token: sql<string>`${claim.token}`.as('token'),
          until: sql<Date>`${sql.param(claim.until, devAgentClaim.until)}::timestamptz`.as('until'),
        })
        .from(devAgentDispatch)
        .where(and(currentAttempt(attempt), eq(devAgentDispatch.threadId, claim.taskId)))
        .for('update')
    )
    .onConflictDoUpdate({ target: devAgentClaim.taskId, set: claim, setWhere: lt(devAgentClaim.epoch, claim.epoch) })
  return rowCount === 1
}

export const replaceExpiredClaim = async (db: Database, previous: ClaimRecord, next: ClaimRecord): Promise<boolean> => {
  const { rowCount } = await db
    .update(devAgentClaim)
    .set(next)
    .where(and(claimAt(previous), eq(devAgentClaim.token, previous.token)))
  return rowCount === 1
}

export const claimForTask = async (db: Database, taskId: string): Promise<ClaimRecord | null> => {
  const [claim] = await db.select().from(devAgentClaim).where(eq(devAgentClaim.taskId, taskId))
  return claim ?? null
}

export const renewedClaim = async (db: Database, claim: ClaimRef, until: Date): Promise<void> => {
  await db
    .update(devAgentClaim)
    .set({ until: sql`greatest(${devAgentClaim.until}, ${sql.param(until, devAgentClaim.until)})` })
    .where(claimAt(claim))
}

export const dropClaim = async (db: Database, claim: ClaimRef): Promise<boolean> => {
  const { rowCount } = await db.delete(devAgentClaim).where(claimAt(claim))
  return rowCount === 1
}
