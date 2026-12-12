// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// Dev's handoff state, shared by the app and the agent: the threads the administrator opened to Dev
// (dev_agent_thread), what they asked Dev to do (dev_agent_dispatch) and the Board claims Dev holds
// for it (dev_agent_claim). Every query on these tables lives here.
import { CHANNEL_PATTERN } from '../channels/policy'
import type { Queryable } from '../db/queryable'
import { MESSAGE_ID_PATTERN } from '../inputs'
import { MESSAGE_TTL_MS, STALE_DELIVERY_MS, TASK_TTL_MS } from './timing'

type DispatchKind = 'message' | 'task'

interface DispatchRecord {
  id: string
  kind: DispatchKind
  adminUserId: string
  messageId: string
  threadId: string
  channel: string
  taskEpoch: number | null
  attempts: number
  createdAt: Date
}

// Attempt counts can be reset by a retry or returned while waiting on dependencies.
// Keep PostgreSQL's full timestamp precision, which a JS Date would truncate.
export type DeliveryAttempt = DispatchRecord & { attempt: string }
export type AttemptRef = Pick<DeliveryAttempt, 'id' | 'attempt'>

type NewDispatch = Pick<DispatchRecord, 'adminUserId' | 'messageId' | 'threadId' | 'channel'> &
  ({ kind: 'message' } | { kind: 'task'; taskEpoch: number })

export const MAX_ATTEMPTS = 3

function taskKey(id: string, epoch: number): string {
  return `task:${id}:${epoch}`
}

export function isExpired(record: Pick<DispatchRecord, 'kind' | 'createdAt'>, now = Date.now()): boolean {
  return now - record.createdAt.getTime() > (record.kind === 'task' ? TASK_TTL_MS : MESSAGE_TTL_MS)
}

// Eve may already have accepted a send whose receipt never made it back to Postgres.
export function deliveryKey(record: Pick<DispatchRecord, 'id'>): string {
  return `bacheca:dispatch:${record.id}`
}

const COLUMNS = `"id", "kind", "adminUserId", "messageId", "threadId", "channel", "taskEpoch", "attempts", "createdAt"`
const OPEN = `("status" = 'pending' OR ("status" = 'delivering' AND "lastAttemptAt" < now() - ($1::int * interval '1 millisecond')))`

/** The delivery attempt still in progress: a recovered retry replaces it with a new "lastAttemptAt". */
function currentAttempt(id: string, attempt: string) {
  return `"id" = ${id} AND "lastAttemptAt" = ${attempt}::timestamptz AND "status" = 'delivering'`
}

/** The administrator's authorization is single-use, even if the web action is replayed. */
export async function createDispatch(db: Queryable, input: NewDispatch): Promise<DispatchRecord | null> {
  if (!MESSAGE_ID_PATTERN.test(input.messageId) || !MESSAGE_ID_PATTERN.test(input.threadId) || !CHANNEL_PATTERN.test(input.channel)) {
    throw new Error('invalid dispatch reference')
  }
  const epoch = input.kind === 'task' ? input.taskEpoch : null
  const key = epoch === null ? `message:${input.messageId}` : taskKey(input.messageId, epoch)
  const inserted = await db.query<DispatchRecord>(
    `INSERT INTO "dev_agent_dispatch" ("id", "key", "kind", "adminUserId", "messageId", "threadId", "channel", "taskEpoch")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT ("key") DO NOTHING
     RETURNING ${COLUMNS}`,
    [crypto.randomUUID(), key, input.kind, input.adminUserId, input.messageId, input.threadId, input.channel, epoch],
  )
  if (inserted.rows[0]) return inserted.rows[0]
  const existing = await db.query<DispatchRecord>(`SELECT ${COLUMNS} FROM "dev_agent_dispatch" WHERE "key" = $1 AND "status" = 'pending'`, [key])
  return existing.rows[0] ?? null
}

type ThreadAuthorization = Pick<DispatchRecord, 'threadId' | 'channel' | 'adminUserId'>

export async function authorizeThread(db: Queryable, input: ThreadAuthorization): Promise<void> {
  if (!MESSAGE_ID_PATTERN.test(input.threadId) || !CHANNEL_PATTERN.test(input.channel)) throw new Error('invalid thread reference')
  await db.query(
    `INSERT INTO "dev_agent_thread" ("threadId", "channel", "adminUserId") VALUES ($1, $2, $3) ON CONFLICT ("threadId") DO NOTHING`,
    [input.threadId, input.channel, input.adminUserId],
  )
}

export async function isThreadAuthorized(db: Queryable, input: ThreadAuthorization): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM "dev_agent_thread" WHERE "threadId" = $1 AND "channel" = $2 AND "adminUserId" = $3`,
    [input.threadId, input.channel, input.adminUserId],
  )
  return rows.length === 1
}

export async function beginDelivery(db: Queryable, id: string): Promise<DeliveryAttempt | null> {
  const { rows } = await db.query<DeliveryAttempt>(
    `UPDATE "dev_agent_dispatch"
        SET "status" = 'delivering', "attempts" = "attempts" + 1, "lastAttemptAt" = clock_timestamp()
      WHERE "id" = $2 AND ${OPEN}
      RETURNING ${COLUMNS}, "lastAttemptAt"::text AS "attempt"`,
    [STALE_DELIVERY_MS, id],
  )
  return rows[0] ?? null
}

type Outcome =
  | { status: 'deferred'; note: string }
  | { status: 'pending' | 'failed'; note?: string; releasedEpoch?: number }
  | { status: 'delivered' | 'refused' | 'expired'; note?: string }

export async function finishDelivery(db: Queryable, attempt: DeliveryAttempt, outcome: Outcome): Promise<boolean> {
  const deferred = outcome.status === 'deferred'
  // Board advances the epoch on claim and keeps it on release. Retry the same Eve send
  // only at the epoch we released, and deduplicate manual retry against that epoch.
  const released = 'releasedEpoch' in outcome ? outcome.releasedEpoch : undefined
  const key = released !== undefined && attempt.kind === 'task' ? taskKey(attempt.messageId, released) : null
  const result = await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "status" = $3, "note" = $4,
            "key" = coalesce($6, "key"), "taskEpoch" = coalesce($7, "taskEpoch"),
            "attempts" = "attempts" - (CASE WHEN $5 THEN 1 ELSE 0 END),
            "consumedAt" = CASE WHEN $3 = 'pending' THEN NULL ELSE now() END
      WHERE ${currentAttempt('$1', '$2')}`,
    [attempt.id, attempt.attempt, deferred ? 'pending' : outcome.status, outcome.note ?? null, deferred, key, released ?? null],
  )
  return result.rowCount === 1
}

type Cursor = Pick<DispatchRecord, 'createdAt' | 'id'>

export async function openDispatches(db: Queryable, options: { limit: number; after?: Cursor | null }): Promise<Cursor[]> {
  const params: unknown[] = [STALE_DELIVERY_MS, options.limit]
  let cursor = ''
  if (options.after) {
    params.push(options.after.createdAt, options.after.id)
    // The cursor passed through a JS Date. Sort and compare at millisecond precision to keep ties stable.
    cursor = `AND (date_trunc('milliseconds', "createdAt"), "id") > ($3, $4)`
  }
  const { rows } = await db.query<Cursor>(
    `SELECT "id", "createdAt" FROM "dev_agent_dispatch"
      WHERE ${OPEN} ${cursor}
      ORDER BY date_trunc('milliseconds', "createdAt"), "id"
      LIMIT $2`,
    params,
  )
  return rows
}

// A resume can be an administrator's answer bound to the task by bindTaskResume.
export async function pendingForEvent(
  db: Queryable,
  channel: string,
  threadId: string,
  match: { messageId: string } | { epoch: number },
): Promise<string[]> {
  const message = 'messageId' in match
  const { rows } = await db.query<{ id: string }>(
    `SELECT "id" FROM "dev_agent_dispatch"
      WHERE "status" = 'pending' AND "channel" = $1 AND "threadId" = $2
        AND ${message ? `"kind" = 'message' AND "messageId" = $3` : '"taskEpoch" = $3'}`,
    [channel, threadId, message ? match.messageId : match.epoch],
  )
  return rows.map(({ id }) => id)
}

export async function pendingTaskDispatches(db: Queryable, channel: string, limit = 20): Promise<DispatchRecord[]> {
  const { rows } = await db.query<DispatchRecord>(
    `SELECT ${COLUMNS} FROM "dev_agent_dispatch" WHERE "taskEpoch" IS NOT NULL AND "status" = 'pending' AND "channel" = $1 ORDER BY "createdAt" LIMIT $2`,
    [channel, limit],
  )
  return rows
}

// Only a new administrator action extends the lifetime of an authorization.
export async function retryTaskDispatch(db: Queryable, taskId: string, epoch: number): Promise<void> {
  await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "status" = 'pending', "attempts" = 0, "note" = NULL, "consumedAt" = NULL, "createdAt" = now()
      WHERE "key" = $1 AND (
        "status" IN ('failed', 'expired', 'refused') OR
        ("status" = 'pending' AND "createdAt" < now() - ($2::int * interval '1 millisecond'))
      )`,
    [taskKey(taskId, epoch), TASK_TTL_MS],
  )
}

export async function withdrawTaskDispatches(db: Queryable, taskId: string, note: string): Promise<void> {
  // Assignment changes do not increment the Board epoch. Retire the dedupe key without
  // ever reusing the withdrawn delivery ID for a later assignment.
  await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "status" = 'refused', "note" = $2, "consumedAt" = now(),
            "key" = CASE WHEN "kind" = 'task' THEN 'withdrawn:' || "id" ELSE "key" END
      WHERE "threadId" = $1 AND "taskEpoch" IS NOT NULL AND "status" <> 'delivered'
        AND "key" NOT LIKE 'withdrawn:%'`,
    [taskId, note],
  )
  // A delivered turn may still hold a proof, even after its lease expired.
  await db.query(`DELETE FROM "dev_agent_claim" WHERE "taskId" = $1`, [taskId])
}

// Bind a resuming reply before unblocking. A retry or a withdrawal must still see it
// as task work when the unblock succeeded but the claim did not.
export async function bindTaskResume(db: Queryable, dispatch: AttemptRef, epoch: number): Promise<boolean> {
  const result = await db.query(
    `UPDATE "dev_agent_dispatch" SET "taskEpoch" = $3
      WHERE ${currentAttempt('$1', '$2')} AND "kind" = 'message' AND ("taskEpoch" IS NULL OR "taskEpoch" = $3)`,
    [dispatch.id, dispatch.attempt, epoch],
  )
  return result.rowCount === 1
}

export async function setThinking(db: Queryable, attempt: AttemptRef, messageId: string): Promise<boolean> {
  // Board stores one reaction per actor and message, even across separate dispatches.
  const result = await db.query(
    `WITH active AS (
       UPDATE "dev_agent_dispatch" SET "thinkingMessageId" = $3 WHERE ${currentAttempt('$1', '$2')} RETURNING "id"
     ), retired AS (
       UPDATE "dev_agent_dispatch" SET "thinkingMessageId" = NULL
         WHERE "id" <> $1 AND "thinkingMessageId" = $3 AND EXISTS (SELECT 1 FROM active)
     )
     SELECT "id" FROM active`,
    [attempt.id, attempt.attempt, messageId],
  )
  return result.rowCount === 1
}

type Indicator = AttemptRef & { messageId: string }

// A failed Board removal must leave the indicator available for a later cleanup.
// An indicator outlives its attempt's delivery, so these match the attempt in any status.
export async function pendingIndicators(db: Queryable, scope: AttemptRef | { olderThanMs: number }): Promise<Indicator[]> {
  const [where, params] = 'id' in scope
    ? [`"id" = $1 AND "lastAttemptAt" = $2::timestamptz`, [scope.id, scope.attempt]]
    : [`"lastAttemptAt" < now() - ($1::int * interval '1 millisecond')`, [scope.olderThanMs]]
  const { rows } = await db.query<Indicator>(
    `SELECT "id", "lastAttemptAt"::text AS "attempt", "thinkingMessageId" AS "messageId"
       FROM "dev_agent_dispatch" WHERE "thinkingMessageId" IS NOT NULL AND ${where}`,
    params,
  )
  return rows
}

export async function clearIndicator(db: Queryable, indicator: Indicator): Promise<void> {
  await db.query(
    `UPDATE "dev_agent_dispatch" SET "thinkingMessageId" = NULL
      WHERE "id" = $1 AND "lastAttemptAt" = $2::timestamptz AND "thinkingMessageId" = $3`,
    [indicator.id, indicator.attempt, indicator.messageId],
  )
}

/** Dev's proof of a Board claim. The epoch travels with the turn; the token stays here. */
export interface ClaimRecord {
  taskId: string
  epoch: number
  token: string
  until: Date
}

const CLAIM_COLUMNS = `"taskId", "epoch", "token", "until"`

// Board increments the epoch on each claim, including after a lease expires.
// A slow write from the previous holder must not replace the new proof.
export async function saveClaim(db: Queryable, claim: ClaimRecord, attempt: AttemptRef): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO "dev_agent_claim" ("taskId", "epoch", "token", "until")
     SELECT $1, $2, $3, $4
       FROM "dev_agent_dispatch"
      WHERE ${currentAttempt('$5', '$6')} AND "threadId" = $1
      FOR UPDATE
     ON CONFLICT ("taskId") DO UPDATE SET "epoch" = excluded."epoch", "token" = excluded."token", "until" = excluded."until"
     WHERE "dev_agent_claim"."epoch" < excluded."epoch"`,
    [claim.taskId, claim.epoch, claim.token, claim.until, attempt.id, attempt.attempt],
  )
  return result.rowCount === 1
}

// A withdrawn claim can never be recreated by a delayed turn, even if the task has
// since been assigned back to Dev without any intervening claim.
export async function replaceExpiredClaim(db: Queryable, previous: ClaimRecord, next: ClaimRecord): Promise<boolean> {
  const result = await db.query(
    `UPDATE "dev_agent_claim" SET "epoch" = $4, "token" = $5, "until" = $6
      WHERE "taskId" = $1 AND "epoch" = $2 AND "token" = $3`,
    [previous.taskId, previous.epoch, previous.token, next.epoch, next.token, next.until],
  )
  return result.rowCount === 1
}

export async function claimForTask(db: Queryable, taskId: string): Promise<ClaimRecord | null> {
  const { rows } = await db.query<ClaimRecord>(`SELECT ${CLAIM_COLUMNS} FROM "dev_agent_claim" WHERE "taskId" = $1`, [taskId])
  return rows[0] ?? null
}

export async function renewedClaim(db: Queryable, claim: Pick<ClaimRecord, 'taskId' | 'epoch'>, until: Date): Promise<void> {
  await db.query(`UPDATE "dev_agent_claim" SET "until" = greatest("until", $3) WHERE "taskId" = $1 AND "epoch" = $2`, [claim.taskId, claim.epoch, until])
}

export async function dropClaim(db: Queryable, taskId: string, epoch: number): Promise<boolean> {
  const result = await db.query(`DELETE FROM "dev_agent_claim" WHERE "taskId" = $1 AND "epoch" = $2`, [taskId, epoch])
  return result.rowCount === 1
}
