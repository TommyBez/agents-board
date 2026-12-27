import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import { eq } from 'drizzle-orm'

import { devAgentDispatch } from '../db/schema.ts'
import { ADMIN, backdateAttempt, beginTask, createdWithinOneMillisecond, outliveTaskAuthority } from '../testing/claims.mjs'
import { testDatabase } from '../testing/database.mjs'
import { createMember } from '../testing/workspace.mjs'
import {
  claimForTask,
  dropClaim,
  renewedClaim,
  saveClaim,
  beginDelivery,
  bindTaskResume,
  deliveryKey,
  finishDelivery,
  handTask,
  hasOpened,
  isExpired,
  lastGiver,
  openDispatches,
  pendingTaskDispatches,
  recordMessage,
  isCurrentAttempt,
  withdrawTaskDispatches,
} from './records.ts'
import { MESSAGE_TTL_MS, RECOVERY_MINUTES, STALE_DELIVERY_MS, TASK_TTL_MS } from './timing.ts'

const LOST_AFTER_MINUTES = STALE_DELIVERY_MS / 60_000

const { db } = await testDatabase()
const LUCA = 'user-luca'
before(async () => {
  await createMember(db, 'admin')
  await createMember(db, 'luca')
})

const message = (id, threadId = id) => ({ userId: ADMIN, messageId: id, threadId, channel: 'generale' })
const task = (id, taskEpoch = 0) => ({ userId: ADMIN, taskId: id, channel: 'design', taskEpoch })

const begin = async (input) => {
  const dispatch = await recordMessage(db, input)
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
  const record = await recordMessage(db, message('m1'))
  const repeated = await recordMessage(db, message('m1'))
  assert.equal(repeated.id, record.id)
  const results = await Promise.all(Array.from({ length: 10 }, async () => await beginDelivery(db, record.id)))
  const attempts = results.filter(Boolean)
  assert.equal(attempts.length, 1)
  assert.equal(await finishDelivery(db, attempts[0], { status: 'delivered' }), true)
  assert.equal(await beginDelivery(db, record.id), null)
  assert.equal(await recordMessage(db, message('m1')), null)
  assert.equal(await beginDelivery(db, 'not-a-uuid'), null)
})

test('a late callback cannot finish the replacement delivery', async () => {
  const { id } = await recordMessage(db, message('crash'))
  const first = await beginDelivery(db, id)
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

test('waiting on a dependency preserves the retry budget and cancellation stops an in-flight delivery', async () => {
  const { id } = await handTask(db, task('waiting'))
  const first = await beginDelivery(db, id)
  assert.equal(await finishDelivery(db, first, { status: 'deferred', note: 'waiting' }), true)
  const next = await beginDelivery(db, id)
  assert.equal(next.attempts, 1)
  assert.equal(await finishDelivery(db, first, { status: 'delivered' }), false)
  await withdrawTaskDispatches(db, 'waiting', 'Cancelled')
  assert.equal(await isCurrentAttempt(db, next), false)
  assert.equal(await finishDelivery(db, next, { status: 'pending' }), false)
  assert.equal(await beginDelivery(db, id), null)
})

test('reopening a task needs a new authorization and a distinct Eve delivery', async () => {
  const closed = await handTask(db, task('t1'))
  await finishDelivery(db, await beginDelivery(db, closed.id), { status: 'delivered' })
  assert.equal(await handTask(db, task('t1')), null)
  const reopened = await handTask(db, task('t1', 1))
  assert.notEqual(deliveryKey(reopened), deliveryKey(closed))
  const pending = await pendingTaskDispatches(db, 'design')
  assert.deepEqual(
    pending.map((record) => record.id),
    [reopened.id]
  )
  assert.deepEqual(await pendingTaskDispatches(db, 'other'), [])
  await withdrawTaskDispatches(db, 't1', 'Cancelled')
  assert.equal(await beginDelivery(db, reopened.id), null)
  assert.deepEqual(await pendingTaskDispatches(db, 'design'), [])
})

test('a retry by another person signs the delivery with that person', async () => {
  const { id } = await handTask(db, task('retry'))
  const first = await beginDelivery(db, id)
  assert.equal(await handTask(db, { ...task('retry'), userId: LUCA }), null)
  await finishDelivery(db, first, { status: 'failed', note: 'send error' })
  const retried = await handTask(db, { ...task('retry'), userId: LUCA })
  assert.equal(retried.id, id)
  const again = await beginDelivery(db, id)
  assert.equal(again.userId, LUCA)
  assert.equal(again.attempts, 1)
  assert.equal(await finishDelivery(db, first, { status: 'pending' }), false)
  assert.equal(await finishDelivery(db, again, { status: 'delivered' }), true)
  assert.equal(await handTask(db, task('retry')), null)
})

test('a thread is open for whoever asked there, not for others', async () => {
  const opened = async (userId, threadId = 'th1') => await hasOpened(db, { threadId, userId })
  assert.equal(await opened(ADMIN), false)
  const asked = await begin(message('m-th1', 'th1'))
  await finishDelivery(db, asked, { status: 'delivered' })
  assert.equal(await opened(ADMIN), true)
  assert.equal(await opened(LUCA), false)
  assert.equal(await opened(ADMIN, 'th2'), false)
  const handed = await handTask(db, { ...task('th2'), userId: LUCA })
  await finishDelivery(db, await beginDelivery(db, handed.id), { status: 'delivered' })
  assert.equal(await opened(LUCA, 'th2'), true)
  await assert.rejects(recordMessage(db, message('m-th3', 'x y')))
  await assert.rejects(recordMessage(db, message('invalid/id')))
  await assert.rejects(handTask(db, task('invalid/id')))
})

test('recovery pages include pending and stale deliveries exactly once across sub-millisecond ties', async () => {
  const records = await Promise.all(Array.from({ length: 5 }, async (_, i) => await recordMessage(db, message(`p${i}`))))
  const ids = records.map(({ id }) => id)
  await createdWithinOneMillisecond(db, ids.toSorted((a, b) => a.localeCompare(b)).toReversed())
  await finishDelivery(db, await beginDelivery(db, ids[0]), { status: 'delivered' })
  await beginDelivery(db, ids[1])
  await beginDelivery(db, ids[2])
  await backdateAttempt(db, ids[2], LOST_AFTER_MINUTES + 1)
  const first = await openDispatches(db, { limit: 2 })
  assert.equal(first.length, 2)
  const second = await openDispatches(db, { limit: 2, after: first.at(-1) })
  assert.deepEqual(
    [...first, ...second].map((row) => row.id).toSorted((a, b) => a.localeCompare(b)),
    ids.slice(2).toSorted((a, b) => a.localeCompare(b))
  )
})

test('a delivery lost since the last recovery run is open again at the next', async () => {
  const attempt = await begin(message('lost'))
  const open = async () => {
    const dispatches = await openDispatches(db, { limit: 50 })
    return dispatches.some((row) => row.id === attempt.id)
  }
  await backdateAttempt(db, attempt.id, LOST_AFTER_MINUTES)
  await backdateAttempt(db, attempt.id, RECOVERY_MINUTES)
  assert.equal(await open(), true)
})

test('late claim saves, renewals and releases cannot replace a newer proof or shorten its lease', async () => {
  const first = await beginTask(db, 'c1', 2)
  const second = await beginTask(db, 'c1', 3)
  const old = { taskId: 'c1', epoch: 3, token: 'old', until: new Date(300_000) }
  const current = { ...old, epoch: 4, token: 'current' }
  assert.equal(await saveClaim(db, old, first), true)
  assert.equal(await saveClaim(db, current, second), true)
  assert.equal(await saveClaim(db, old, first), false)
  assert.equal(await dropClaim(db, old.taskId, old.epoch), false)
  await renewedClaim(db, current, new Date(600_000))
  await renewedClaim(db, current, new Date(500_000))
  await renewedClaim(db, old, new Date(700_000))
  const stored = await claimForTask(db, current.taskId)
  assert.equal(stored.token, current.token)
  assert.deepEqual(stored.until, new Date(600_000))
  assert.equal(await dropClaim(db, current.taskId, current.epoch), true)
  assert.equal(await claimForTask(db, current.taskId), null)
})

test('a withdrawn assignment can be authorized anew before any claim, without reviving its previous attempt', async () => {
  const old = await beginTask(db, 'reassigned', 0)
  await withdrawTaskDispatches(db, 'reassigned', 'Reassigned')
  const replacement = await handTask(db, task('reassigned'))
  assert.notEqual(replacement.id, old.id)
  const repeated = await handTask(db, task('reassigned'))
  assert.equal(repeated.id, replacement.id)
  const late = { taskId: 'reassigned', epoch: 1, token: 'late', until: new Date() }
  assert.equal(await saveClaim(db, late, old), false)
  assert.equal(await finishDelivery(db, old, { status: 'pending', releasedEpoch: 1 }), false)
  assert.equal(await beginDelivery(db, old.id), null)
  const attempt = await beginDelivery(db, replacement.id)
  assert.equal(attempt.taskEpoch, 0)
})

test('a failed send retries the same Eve delivery at the released Board epoch', async () => {
  const first = await beginTask(db, 'released', 0)
  await finishDelivery(db, first, { status: 'pending', releasedEpoch: 1 })
  const next = await beginDelivery(db, first.id)
  assert.equal(deliveryKey(next), deliveryKey(first))
  assert.equal(next.taskEpoch, 1)
  assert.equal(next.attempts, 2)
  await finishDelivery(db, next, { status: 'failed', releasedEpoch: 2 })
  const manual = await handTask(db, task('released', 2))
  assert.equal(manual.id, first.id)
  const retried = await beginDelivery(db, manual.id)
  assert.equal(retried.taskEpoch, 2)
  assert.equal(retried.attempts, 1)
})

test('a delivery whose released epoch already has another dispatch gives way to it', async () => {
  const late = await beginTask(db, 'overtaken', 1)
  const next = await handTask(db, task('overtaken', 2))
  assert.equal(await finishDelivery(db, late, { status: 'pending', releasedEpoch: 2 }), false)
  const [closed] = await db.select().from(devAgentDispatch).where(eq(devAgentDispatch.id, late.id))
  assert.equal(closed.status, 'refused')
  assert.equal(closed.taskEpoch, 1)
  const begun = await beginDelivery(db, next.id)
  assert.equal(begun.taskEpoch, 2)
})

test('a task handed again before it is delivered starts afresh, whether it waited, expired, failed or was refused', async () => {
  await Promise.all(
    ['pending', 'expired', 'failed', 'refused'].map(async (status) => {
      const id = `old-${status}`
      const record = await handTask(db, task(id, 4))
      if (status !== 'pending') {
        await finishDelivery(db, await beginDelivery(db, record.id), { status })
      }
      await outliveTaskAuthority(db, record.id)
      const outlived = await db.select().from(devAgentDispatch).where(eq(devAgentDispatch.id, record.id))
      assert.equal(isExpired(outlived.at(0)), true)
      await handTask(db, task(id, 4))
      const renewed = await beginDelivery(db, record.id)
      assert.equal(isExpired(renewed), false)
      assert.equal(renewed.attempts, 1)
      await finishDelivery(db, renewed, { status: 'delivered' })
    })
  )
})

test('the last giver of a task is who asked for its newest work, a reply that resumed it included', async () => {
  assert.equal(await lastGiver(db, 'given'), null)
  await handTask(db, task('given', 0))
  await recordMessage(db, { ...message('comment', 'given'), userId: LUCA })
  assert.equal(await lastGiver(db, 'given'), ADMIN)
  await bindTaskResume(db, await begin({ ...message('answer', 'given'), userId: LUCA }), 1)
  assert.equal(await lastGiver(db, 'given'), LUCA)
})

test('resuming a blocked task stays bound to its epoch through claim errors and withdrawal', async () => {
  const { id } = await recordMessage(db, message('resume', 'blocked'))
  const first = await beginDelivery(db, id)
  assert.equal(await bindTaskResume(db, first, 3), true)
  await finishDelivery(db, first, { status: 'pending', note: 'claim unavailable' })
  const retry = await beginDelivery(db, id)
  assert.equal(retry.taskEpoch, 3)
  await withdrawTaskDispatches(db, 'blocked', 'Cancelled')
  assert.equal(await isCurrentAttempt(db, retry), false)
  assert.equal(await finishDelivery(db, retry, { status: 'delivered' }), false)
})
