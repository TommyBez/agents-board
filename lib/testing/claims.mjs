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
