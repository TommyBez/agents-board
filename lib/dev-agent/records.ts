// Durable, single-use authorizations for the developer agent (dev_agent_* in lib/db/schema.ts).
// The web app writes a dispatch only after its session check says the caller is the administrator;
// the agent consumes it once, re-checks it against the board and the database, and only then starts a
// turn. Nothing else can make Dev act: the HTTP nudge carries just the record's ID.
//
// No imports, plain SQL over any `pg`-compatible client, so the app (lib/db pool), the agent (agent/)
// and the tests (records.test.mjs) share one implementation.

export interface Queryable {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount?: number | null }>
}

export type DispatchKind = 'message' | 'task'
export type DispatchStatus = 'pending' | 'delivering' | 'delivered' | 'refused' | 'failed' | 'expired'

export interface DispatchRecord {
  id: string
  key: string
  kind: DispatchKind
  adminUserId: string
  messageId: string
  threadId: string
  channel: string
  taskEpoch: number | null
  status: DispatchStatus
  attempts: number
  lastAttemptAt: Date | null
  consumedAt: Date | null
  thinkingMessageId: string | null
  note: string | null
  createdAt: Date
}

export interface ClaimRecord {
  taskId: string
  threadId: string
  dispatchId: string | null
  epoch: number
  token: string
  until: Date
  leaseSeconds: number
}

/** How long an authorization stays usable: a message is answered now or never, a task may wait on others. */
export const MESSAGE_TTL_MS = 24 * 60 * 60 * 1000
export const TASK_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** A delivery that started this long ago and never settled (a crashed process) may be tried again. */
export const STALE_DELIVERY_MS = 10 * 60 * 1000
/** After this many attempts a dispatch fails for good, with a note in the thread. */
export const MAX_ATTEMPTS = 3

const ID = /^[\w-]{1,64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A dispatch ID as the nudge carries it; anything else is refused before touching the database. */
export function isDispatchId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** One authorization per message, and one per task epoch: the same request twice is the same record. */
export function dispatchKey(kind: DispatchKind, messageId: string, taskEpoch: number | null): string {
  return kind === 'task' ? `task:${messageId}:${taskEpoch ?? 0}` : `message:${messageId}`
}

/** True when the record is too old to act on. */
export function isExpired(record: Pick<DispatchRecord, 'kind' | 'createdAt'>, now = Date.now()): boolean {
  return now - record.createdAt.getTime() > (record.kind === 'task' ? TASK_TTL_MS : MESSAGE_TTL_MS)
}

/** eve's idempotency key for a dispatch: the same for every attempt, so a retry after an accepted send isn't a second turn. */
export function deliveryKey(record: Pick<DispatchRecord, 'id'>): string {
  return `bacheca:dispatch:${record.id}`
}

const COLUMNS = `"id", "key", "kind", "adminUserId", "messageId", "threadId", "channel", "taskEpoch", "status", "attempts",
  "lastAttemptAt", "consumedAt", "thinkingMessageId", "note", "createdAt"`

function toRecord(row: Record<string, unknown>): DispatchRecord {
  return {
    id: String(row.id),
    key: String(row.key),
    kind: row.kind as DispatchKind,
    adminUserId: String(row.adminUserId),
    messageId: String(row.messageId),
    threadId: String(row.threadId),
    channel: String(row.channel),
    taskEpoch: row.taskEpoch === null || row.taskEpoch === undefined ? null : Number(row.taskEpoch),
    status: row.status as DispatchStatus,
    attempts: Number(row.attempts),
    lastAttemptAt: row.lastAttemptAt ? new Date(row.lastAttemptAt as string) : null,
    consumedAt: row.consumedAt ? new Date(row.consumedAt as string) : null,
    thinkingMessageId: (row.thinkingMessageId as string | null) ?? null,
    note: (row.note as string | null) ?? null,
    createdAt: new Date(row.createdAt as string),
  }
}

export interface NewDispatch {
  kind: DispatchKind
  adminUserId: string
  messageId: string
  threadId: string
  channel: string
  taskEpoch?: number | null
}

/**
 * Records that the administrator asked Dev for this. Call it only after the session check. Returns the
 * record to nudge the agent with, or null when the same request was already recorded and is no longer
 * pending (it ran, or was refused: it never runs twice).
 */
export async function createDispatch(db: Queryable, input: NewDispatch): Promise<DispatchRecord | null> {
  for (const value of [input.messageId, input.threadId, input.channel]) if (!ID.test(value)) throw new Error('invalid dispatch reference')
  const epoch = input.kind === 'task' ? (input.taskEpoch ?? 0) : null
  const key = dispatchKey(input.kind, input.messageId, epoch)
  const inserted = await db.query(
    `INSERT INTO "dev_agent_dispatch" ("id", "key", "kind", "adminUserId", "messageId", "threadId", "channel", "taskEpoch")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT ("key") DO NOTHING
     RETURNING ${COLUMNS}`,
    [crypto.randomUUID(), key, input.kind, input.adminUserId, input.messageId, input.threadId, input.channel, epoch],
  )
  if (inserted.rows[0]) return toRecord(inserted.rows[0])
  const existing = await db.query(`SELECT ${COLUMNS} FROM "dev_agent_dispatch" WHERE "key" = $1 AND "status" = 'pending'`, [key])
  return existing.rows[0] ? toRecord(existing.rows[0]) : null
}

/** Marks a thread as opened to Dev by the administrator (an @dev mention, or a task assigned to Dev). */
export async function authorizeThread(db: Queryable, input: { threadId: string; channel: string; adminUserId: string }): Promise<void> {
  if (!ID.test(input.threadId) || !ID.test(input.channel)) throw new Error('invalid thread reference')
  await db.query(
    `INSERT INTO "dev_agent_thread" ("threadId", "channel", "adminUserId") VALUES ($1, $2, $3) ON CONFLICT ("threadId") DO NOTHING`,
    [input.threadId, input.channel, input.adminUserId],
  )
}

/** The administrator who opened this thread to Dev, or null when nobody did. */
/** Whether an administrator archived the channel: Dev neither starts nor keeps working there. */
export async function isChannelArchived(db: Queryable, channel: string): Promise<boolean> {
  const { rows } = await db.query<{ archived: boolean }>('select exists(select 1 from archived_channel where path = $1) as archived', [channel])
  return rows[0]?.archived === true
}

export async function threadAuthorization(db: Queryable, threadId: string): Promise<{ channel: string; adminUserId: string } | null> {
  const { rows } = await db.query<{ channel: string; adminUserId: string }>(`SELECT "channel", "adminUserId" FROM "dev_agent_thread" WHERE "threadId" = $1`, [threadId])
  return rows[0] ?? null
}

/**
 * Takes a record for one delivery attempt: pending, or stuck in a delivery a crashed process started.
 * Exactly one caller wins; everyone else (a replay, a concurrent nudge) gets null.
 */
export async function beginDelivery(db: Queryable, id: string, staleMs = STALE_DELIVERY_MS): Promise<DispatchRecord | null> {
  if (!isDispatchId(id)) return null
  const { rows } = await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "status" = 'delivering', "attempts" = "attempts" + 1, "lastAttemptAt" = now()
      WHERE "id" = $1
        AND ("status" = 'pending' OR ("status" = 'delivering' AND "lastAttemptAt" < now() - ($2::int * interval '1 millisecond')))
      RETURNING ${COLUMNS}`,
    [id, staleMs],
  )
  return rows[0] ? toRecord(rows[0]) : null
}

/**
 * Ends an attempt: delivered/refused/failed/expired for good, or pending to be tried again. `undoAttempt`
 * gives the attempt back when nothing was tried (a task still waiting on others).
 */
export async function finishDelivery(
  db: Queryable,
  id: string,
  outcome: { status: Exclude<DispatchStatus, 'delivering'>; note?: string | null; undoAttempt?: boolean },
): Promise<void> {
  await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "status" = $2, "note" = $3,
            "attempts" = CASE WHEN $4 THEN greatest("attempts" - 1, 0) ELSE "attempts" END,
            "consumedAt" = CASE WHEN $2 = 'pending' THEN NULL ELSE now() END
      WHERE "id" = $1`,
    [id, outcome.status, outcome.note ?? null, outcome.undoAttempt === true],
  )
}

/** Records still open: pending (a task waiting on others, a nudge that never arrived) or stuck delivering. */
export async function openDispatches(db: Queryable, options: { limit?: number; after?: { createdAt: Date; id: string } | null; staleMs?: number } = {}): Promise<DispatchRecord[]> {
  const params: unknown[] = [options.staleMs ?? STALE_DELIVERY_MS, Math.min(Math.max(options.limit ?? 50, 1), 200)]
  let cursor = ''
  if (options.after) {
    params.push(options.after.createdAt, options.after.id)
    // The cursor's createdAt went through a JS Date (milliseconds): compare and order at that precision,
    // or a row later in the same millisecond comes back on the next page and pushes another one out.
    cursor = `AND (date_trunc('milliseconds', "createdAt"), "id") > ($3, $4)`
  }
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM "dev_agent_dispatch"
      WHERE ("status" = 'pending' OR ("status" = 'delivering' AND "lastAttemptAt" < now() - ($1::int * interval '1 millisecond'))) ${cursor}
      ORDER BY date_trunc('milliseconds', "createdAt"), "id"
      LIMIT $2`,
    params,
  )
  return rows.map(toRecord)
}

/** Pending task authorizations in a channel: what may have become ready when a task there completed. */
export async function pendingTaskDispatches(db: Queryable, channel: string, limit = 20): Promise<DispatchRecord[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM "dev_agent_dispatch" WHERE "kind" = 'task' AND "status" = 'pending' AND "channel" = $1 ORDER BY "createdAt" LIMIT $2`,
    [channel, limit],
  )
  return rows.map(toRecord)
}

/** The admin retries a ready task whose delivery gave up: that epoch's record becomes deliverable again. */
export async function retryFailedTaskDispatch(db: Queryable, taskId: string, epoch: number): Promise<void> {
  await db.query(
    `UPDATE "dev_agent_dispatch" SET "status" = 'pending', "attempts" = 0, "note" = NULL, "consumedAt" = NULL
      WHERE "key" = $1 AND "status" = 'failed'`,
    [dispatchKey('task', taskId, epoch)],
  )
}

/** Withdraws every open authorization for a task: it was cancelled, completed or taken away from Dev. */
export async function withdrawTaskDispatches(db: Queryable, taskId: string, note: string): Promise<void> {
  await db.query(
    `UPDATE "dev_agent_dispatch" SET "status" = 'refused', "note" = $2, "consumedAt" = now()
      WHERE "kind" = 'task' AND "messageId" = $1 AND "status" IN ('pending', 'delivering')`,
    [taskId, note],
  )
}

export async function getDispatch(db: Queryable, id: string): Promise<DispatchRecord | null> {
  if (!isDispatchId(id)) return null
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM "dev_agent_dispatch" WHERE "id" = $1`, [id])
  return rows[0] ? toRecord(rows[0]) : null
}

// ---- the thinking indicator: which message carries Dev's 👀, kept with the dispatch, not in memory ----

export async function setThinking(db: Queryable, id: string, messageId: string | null): Promise<void> {
  await db.query(`UPDATE "dev_agent_dispatch" SET "thinkingMessageId" = $2 WHERE "id" = $1`, [id, messageId])
}

/** Takes the indicators to clear: a thread's (its turn ended), or every one older than `olderThanMs`. */
export async function takeThinking(db: Queryable, scope: { threadId: string } | { olderThanMs: number }): Promise<string[]> {
  const [where, param] =
    'threadId' in scope
      ? [`"threadId" = $1`, scope.threadId]
      : [`coalesce("lastAttemptAt", "createdAt") < now() - ($1::int * interval '1 millisecond')`, scope.olderThanMs]
  const { rows } = await db.query<{ thinkingMessageId: string }>(
    `WITH taken AS (
       SELECT "id", "thinkingMessageId" FROM "dev_agent_dispatch"
        WHERE "thinkingMessageId" IS NOT NULL AND ${where}
        FOR UPDATE SKIP LOCKED
     )
     UPDATE "dev_agent_dispatch" d SET "thinkingMessageId" = NULL
       FROM taken WHERE d."id" = taken."id"
     RETURNING taken."thinkingMessageId" AS "thinkingMessageId"`,
    [param],
  )
  return [...new Set(rows.map((row) => row.thinkingMessageId).filter(Boolean))]
}

// ---- the claim Dev holds on a task while a turn works it ----

function toClaim(row: Record<string, unknown>): ClaimRecord {
  return {
    taskId: String(row.taskId),
    threadId: String(row.threadId),
    dispatchId: (row.dispatchId as string | null) ?? null,
    epoch: Number(row.epoch),
    token: String(row.token),
    until: new Date(row.until as string),
    leaseSeconds: Number(row.leaseSeconds),
  }
}

export async function saveClaim(db: Queryable, claim: ClaimRecord): Promise<void> {
  await db.query(
    `INSERT INTO "dev_agent_claim" ("taskId", "threadId", "dispatchId", "epoch", "token", "until", "leaseSeconds")
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ("taskId") DO UPDATE SET "threadId" = excluded."threadId", "dispatchId" = excluded."dispatchId",
       "epoch" = excluded."epoch", "token" = excluded."token", "until" = excluded."until", "leaseSeconds" = excluded."leaseSeconds"`,
    [claim.taskId, claim.threadId, claim.dispatchId, claim.epoch, claim.token, claim.until, claim.leaseSeconds],
  )
}

export async function claimForThread(db: Queryable, threadId: string): Promise<ClaimRecord | null> {
  const { rows } = await db.query(`SELECT * FROM "dev_agent_claim" WHERE "threadId" = $1 LIMIT 1`, [threadId])
  return rows[0] ? toClaim(rows[0]) : null
}

export async function renewedClaim(db: Queryable, taskId: string, until: Date): Promise<void> {
  await db.query(`UPDATE "dev_agent_claim" SET "until" = $2 WHERE "taskId" = $1`, [taskId, until])
}

/** Forgets a claim once it's settled, released or lost. Only the holder of this exact epoch may drop it. */
export async function dropClaim(db: Queryable, taskId: string, epoch: number): Promise<boolean> {
  const result = await db.query(`DELETE FROM "dev_agent_claim" WHERE "taskId" = $1 AND "epoch" = $2`, [taskId, epoch])
  return (result.rowCount ?? 0) > 0
}

/** True when a claim needs renewing: a third or less of its lease is left. */
export function claimDue(claim: Pick<ClaimRecord, 'until' | 'leaseSeconds'>, now = Date.now()): boolean {
  return claim.until.getTime() - now < (claim.leaseSeconds * 1000) / 3
}
