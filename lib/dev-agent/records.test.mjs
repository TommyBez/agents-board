import assert from 'node:assert/strict'
import { test } from 'node:test'

import { newSharedPath } from '../spaces/identity.ts'
import { ADMIN, backdateAttempt, createdWithinOneMillisecond, outliveTaskAuthority } from '../testing/claims.mjs'
import { testDatabase } from '../testing/database.mjs'
import { pluck } from '../testing/pluck.mjs'
import { createMember } from '../testing/workspace.mjs'
import {
  claimForTask,
  dropClaim,
  renewedClaim,
  saveClaim,
  authorizeThread,
  beginDelivery,
  createDispatch,
  deliveryKey,
  finishDelivery,
  isExpired,
  isThreadAuthorized,
  openDispatches,
  pendingTaskDispatches,
  retryTaskDispatch,
  isCurrentAttempt,
  withdrawTaskDispatches,
} from './records.ts'
import { MESSAGE_TTL_MS, RECOVERY_MINUTES, STALE_DELIVERY_MS, TASK_TTL_MS } from './timing.ts'

const LOST_AFTER_MINUTES = STALE_DELIVERY_MS / 60_000

const { db } = await testDatabase()
await createMember(db, 'admin')

const message = (id, threadId = id) => ({ kind: 'message', adminUserId: ADMIN, messageId: id, threadId, channel: 'generale' })
const task = (id, taskEpoch = 0) => ({ ...message(id), kind: 'task', taskEpoch, channel: 'design' })

const begin = async (input) => {
  const dispatch = await createDispatch(db, input)
  return await beginDelivery(db, dispatch.id)
}

test('a task stays authorized after a message of the same age has expired, then expires too', () => {
  const now = Date.now()
  const expired = (age) => ['message', 'task'].filter((kind) => isExpired({ kind, createdAt: new Date(now - age) }, now))
  assert.deepEqual(expired(MESSAGE_TTL_MS), [])
  assert.deepEqual(expired(MESSAGE_TTL_MS + 1), ['message'])
  assert.deepEqual(expired(TASK_TTL_MS + 1), ['message', 'task'])
})

test('concurrent nudges consume a single authorization exactly once', async () => {
  const { id } = await createDispatch(db, message('m1'))
  assert.partialDeepStrictEqual(await createDispatch(db, message('m1')), { id })
  const results = await Promise.all(Array.from({ length: 10 }, async () => await beginDelivery(db, id)))
  const attempts = results.filter(Boolean)
  assert.equal(attempts.length, 1)
  assert.equal(await finishDelivery(db, attempts[0], { status: 'delivered' }), true)
  assert.equal(await beginDelivery(db, id), null)
  assert.equal(await createDispatch(db, message('m1')), null)
  assert.equal(await beginDelivery(db, 'not-a-uuid'), null)
})

test('a late callback cannot finish the replacement delivery', async () => {
  const first = await begin(message('crash'))
  const { id } = first
  await backdateAttempt(db, id, LOST_AFTER_MINUTES - 1)
  assert.equal(await beginDelivery(db, id), null)
  await backdateAttempt(db, id, LOST_AFTER_MINUTES + 1)
  const current = await beginDelivery(db, id)
  assert.equal(current.attempts, 2)
  assert.equal(deliveryKey(current), deliveryKey(first))
  assert.equal(await isCurrentAttempt(db, current), true)
  assert.equal(await isCurrentAttempt(db, first), false)
  assert.equal(await finishDelivery(db, first, { status: 'failed' }), false)
  assert.equal(await finishDelivery(db, current, { status: 'delivered' }), true)
})

test('reopening a task needs a new authorization and a distinct Eve delivery', async () => {
  const closed = await begin(task('t1'))
  await finishDelivery(db, closed, { status: 'delivered' })
  assert.equal(await createDispatch(db, task('t1')), null)
  const reopened = await createDispatch(db, task('t1', 1))
  assert.notEqual(deliveryKey(reopened), deliveryKey(closed))
  assert.deepEqual(pluck(await pendingTaskDispatches(db, 'design'), 'id'), [reopened.id])
  assert.deepEqual(await pendingTaskDispatches(db, 'other'), [])
  await withdrawTaskDispatches(db, 't1', 'Cancelled')
  assert.equal(await beginDelivery(db, reopened.id), null)
  assert.deepEqual(await pendingTaskDispatches(db, 'design'), [])
})

test('admin retry of a failed delivery cannot revive another epoch or a delivered record', async () => {
  const first = await begin(task('retry'))
  await finishDelivery(db, first, { status: 'failed', note: 'send error' })
  await retryTaskDispatch(db, 'retry', 1)
  assert.equal(await createDispatch(db, task('retry')), null)
  await retryTaskDispatch(db, 'retry', 0)
  const again = await beginDelivery(db, first.id)
  assert.equal(again.attempts, 1)
  assert.equal(await finishDelivery(db, first, { status: 'pending' }), false)
  assert.equal(await finishDelivery(db, again, { status: 'delivered' }), true)
  await retryTaskDispatch(db, 'retry', 0)
  assert.equal(await createDispatch(db, task('retry')), null)
})

test('thread authorization stays bound to its original channel and administrator', async () => {
  const thread = { threadId: 'th1', channel: 'generale', adminUserId: ADMIN }
  const moved = { ...thread, channel: 'altro' }
  assert.equal(await isThreadAuthorized(db, thread), false)
  await authorizeThread(db, thread)
  await authorizeThread(db, moved)
  assert.equal(await isThreadAuthorized(db, thread), true)
  assert.equal(await isThreadAuthorized(db, moved), false)
  assert.equal(await isThreadAuthorized(db, { ...thread, adminUserId: 'someone-else' }), false)
  await assert.rejects(authorizeThread(db, { ...thread, threadId: 'x y' }))
  await assert.rejects(createDispatch(db, message('invalid/id')))
  const clientSpace = newSharedPath()
  await assert.rejects(authorizeThread(db, { ...thread, channel: clientSpace }))
  await assert.rejects(createDispatch(db, { ...message('m2'), channel: clientSpace }))
})

test('recovery finds pending and stale deliveries once, oldest first across sub-millisecond ties', async () => {
  const records = await Promise.all(Array.from({ length: 5 }, async (_, i) => await createDispatch(db, message(`p${i}`))))
  const ids = pluck(records, 'id').toSorted((a, b) => b.localeCompare(a))
  await createdWithinOneMillisecond(db, ids)
  await finishDelivery(db, await beginDelivery(db, ids[0]), { status: 'delivered' })
  await beginDelivery(db, ids[1])
  await beginDelivery(db, ids[2])
  await backdateAttempt(db, ids[2], LOST_AFTER_MINUTES + 1)
  assert.deepEqual(pluck(await openDispatches(db), 'id'), ids.slice(2))
})

test('a delivery lost since the last recovery run is open again at the next', async () => {
  const { id } = await begin(message('lost'))
  await backdateAttempt(db, id, RECOVERY_MINUTES)
  assert.ok(pluck(await openDispatches(db), 'id').includes(id))
})

test('late claim saves, renewals and releases cannot replace a newer proof or shorten its lease', async () => {
  const first = await begin(task('c1', 2))
  const second = await begin(task('c1', 3))
  const old = { taskId: 'c1', epoch: 3, token: 'old', until: new Date(300_000) }
  const current = { ...old, epoch: 4, token: 'current' }
  assert.equal(await saveClaim(db, old, first), true)
  assert.equal(await saveClaim(db, current, second), true)
  assert.equal(await saveClaim(db, old, first), false)
  assert.equal(await dropClaim(db, old), false)
  await renewedClaim(db, current, new Date(600_000))
  await renewedClaim(db, current, new Date(500_000))
  await renewedClaim(db, old, new Date(700_000))
  assert.deepEqual(await claimForTask(db, 'c1'), { ...current, until: new Date(600_000) })
  assert.equal(await dropClaim(db, current), true)
  assert.equal(await claimForTask(db, 'c1'), null)
})

test('a failed send retries the same Eve delivery at the released Board epoch', async () => {
  const first = await begin(task('released'))
  await finishDelivery(db, first, { status: 'pending', releasedEpoch: 1 })
  const next = await begin(task('released', 1))
  assert.partialDeepStrictEqual(next, { id: first.id, taskEpoch: 1, attempts: 2 })
  assert.equal(deliveryKey(next), deliveryKey(first))
  await finishDelivery(db, next, { status: 'failed', releasedEpoch: 2 })
  await retryTaskDispatch(db, 'released', 2)
  assert.partialDeepStrictEqual(await beginDelivery(db, first.id), { taskEpoch: 2 })
})

test('a delivery whose released epoch already has another dispatch gives way to it', async () => {
  const late = await begin(task('overtaken', 1))
  await createDispatch(db, task('overtaken', 2))
  assert.equal(await finishDelivery(db, late, { status: 'pending', releasedEpoch: 2 }), false)
})

test('only an explicit retry can renew task authority after expiry, failure or refusal', async () => {
  await Array.fromAsync(['pending', 'expired', 'failed', 'refused'], async (status) => {
    const record = await createDispatch(db, task(status, 4))
    if (status !== 'pending') {
      await finishDelivery(db, await beginDelivery(db, record.id), { status })
    }
    await outliveTaskAuthority(db, record.id)
    const automatic = await createDispatch(db, task(status, 4))
    assert.ok(!automatic || isExpired(automatic))
    await retryTaskDispatch(db, status, 4)
    const renewed = await beginDelivery(db, record.id)
    assert.equal(isExpired(renewed), false)
    assert.equal(renewed.attempts, 1)
  })
})
