import assert from 'node:assert/strict'
import { beginDelivery, createDispatch } from '../dev-agent/records.ts'
import { saveClaim } from '../dev-agent/claim-store.ts'

export async function beginTask(db, taskId, taskEpoch) {
  const dispatch = await createDispatch(db, {
    kind: 'task', adminUserId: 'u_admin', messageId: taskId, threadId: taskId, channel: 'design', taskEpoch,
  })
  return beginDelivery(db, dispatch.id)
}

export async function storeClaim(db, proof) {
  const attempt = await beginTask(db, proof.taskId, proof.epoch - 1)
  const claim = { ...proof, dispatchId: attempt.id }
  assert.equal(await saveClaim(db, claim, attempt.attempt), true)
  return claim
}
