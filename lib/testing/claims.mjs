import assert from 'node:assert/strict'

import { beginDelivery, createDispatch, saveClaim } from '../dev-agent/records.ts'

export const ADMIN = 'user-admin'

export const beginTask = async (db, taskId, taskEpoch) => {
  const dispatch = await createDispatch(db, {
    kind: 'task',
    adminUserId: ADMIN,
    messageId: taskId,
    threadId: taskId,
    channel: 'design',
    taskEpoch,
  })
  return await beginDelivery(db, dispatch.id)
}

export const storeClaim = async (db, proof) => {
  const attempt = await beginTask(db, proof.taskId, proof.epoch - 1)
  assert.equal(await saveClaim(db, proof, attempt), true)
  return proof
}

export const backdateAttempt = async (db, id, minutes) => {
  await db.$client.query(`UPDATE dev_agent_dispatch SET "lastAttemptAt" = now() - $2::int * interval '1 minute' WHERE id = $1`, [
    id,
    minutes,
  ])
}

export const outliveTaskAuthority = async (db, id) => {
  await db.$client.query(`UPDATE dev_agent_dispatch SET "createdAt" = now() - interval '8 days' WHERE id = $1`, [id])
}

export const createdWithinOneMillisecond = async (db, ids) => {
  await db.$client.query(
    `UPDATE dev_agent_dispatch
        SET "createdAt" = '2026-01-01 00:00:00.123+00'::timestamptz + array_position($1::text[], id) * interval '7 microseconds'
      WHERE id = ANY($1)`,
    [ids]
  )
}
