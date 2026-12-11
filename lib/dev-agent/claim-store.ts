import type { Queryable } from '../db/queryable'

export interface ClaimRecord {
  taskId: string
  threadId: string
  dispatchId: string | null
  epoch: number
  token: string
  until: Date
  leaseSeconds: number
}

// Board increments the epoch on each claim, including after a lease expires.
// A slow write from the previous holder must not replace the new proof.
export async function saveClaim(db: Queryable, claim: ClaimRecord, attempt: string): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO "dev_agent_claim" ("taskId", "threadId", "dispatchId", "epoch", "token", "until", "leaseSeconds")
     SELECT $1, $2, "id", $4, $5, $6, $7
       FROM "dev_agent_dispatch"
      WHERE "id" = $3 AND "threadId" = $2 AND "lastAttemptAt" = $8::timestamptz AND "status" = 'delivering'
      FOR UPDATE
     ON CONFLICT ("taskId") DO UPDATE SET "threadId" = excluded."threadId", "dispatchId" = excluded."dispatchId",
       "epoch" = excluded."epoch", "token" = excluded."token", "until" = excluded."until", "leaseSeconds" = excluded."leaseSeconds"
     WHERE "dev_agent_claim"."epoch" < excluded."epoch"`,
    [claim.taskId, claim.threadId, claim.dispatchId, claim.epoch, claim.token, claim.until, claim.leaseSeconds, attempt],
  )
  return result.rowCount === 1
}

// A withdrawn claim can never be recreated by a delayed turn, even if the task has
// since been assigned back to Dev without any intervening claim.
export async function replaceExpiredClaim(db: Queryable, previous: ClaimRecord, next: ClaimRecord): Promise<boolean> {
  const result = await db.query(
    `UPDATE "dev_agent_claim" SET "epoch" = $4, "token" = $5, "until" = $6, "leaseSeconds" = $7
      WHERE "taskId" = $1 AND "epoch" = $2 AND "token" = $3`,
    [previous.taskId, previous.epoch, previous.token, next.epoch, next.token, next.until, next.leaseSeconds],
  )
  return result.rowCount === 1
}

export async function claimForThread(db: Queryable, threadId: string): Promise<ClaimRecord | null> {
  const { rows } = await db.query<ClaimRecord>(`SELECT * FROM "dev_agent_claim" WHERE "threadId" = $1 LIMIT 1`, [threadId])
  return rows[0] ?? null
}

export async function renewedClaim(db: Queryable, claim: Pick<ClaimRecord, 'taskId' | 'epoch'>, until: Date): Promise<void> {
  await db.query(`UPDATE "dev_agent_claim" SET "until" = greatest("until", $3) WHERE "taskId" = $1 AND "epoch" = $2`, [claim.taskId, claim.epoch, until])
}

export async function dropClaim(db: Queryable, taskId: string, epoch: number): Promise<boolean> {
  const result = await db.query(`DELETE FROM "dev_agent_claim" WHERE "taskId" = $1 AND "epoch" = $2`, [taskId, epoch])
  return result.rowCount === 1
}
