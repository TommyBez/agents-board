import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { beginTask } from '../testing/claims.mjs'
import { testDatabase } from '../testing/database.mjs'
import { claimForThread, dropClaim, renewedClaim, saveClaim } from './claim-store.ts'
import { createPublication, getPublication, invalidatePublications, markPublished, publicationFiles } from './publications.ts'
import {
  authorizeThread,
  beginDelivery,
  bindTaskResume,
  createDispatch,
  deliveryKey,
  finishDelivery,
  isExpired,
  isThreadAuthorized,
  openDispatches,
  pendingTaskDispatches,
  retryTaskDispatch,
  setThinking,
  clearIndicator,
  pendingIndicators,
  withdrawTaskDispatches,
} from './records.ts'

const { db, skip } = await testDatabase()
before(async () => {
  if (!skip) await db.query(`INSERT INTO "user" ("id", "name", "email") VALUES ('u_admin', 'Admin', 'admin@example.com')`)
})

const message = (id, threadId = id) => ({ kind: 'message', adminUserId: 'u_admin', messageId: id, threadId, channel: 'generale' })
const task = (id, taskEpoch = 0) => ({ ...message(id), kind: 'task', taskEpoch, channel: 'design' })

async function backdate(id, minutes) {
  await db.query(`UPDATE "dev_agent_dispatch" SET "lastAttemptAt" = now() - $2::int * interval '1 minute' WHERE "id" = $1`, [id, minutes])
}

test('message authority lasts one day, task authority lasts a week', () => {
  const createdAt = new Date('2026-01-01T00:00:00Z')
  for (const [kind, days] of [['message', 1], ['task', 7]]) {
    const deadline = createdAt.getTime() + days * 86_400_000
    assert.equal(isExpired({ kind, createdAt }, deadline), false, kind)
    assert.equal(isExpired({ kind, createdAt }, deadline + 1), true, kind)
  }
})

test('concurrent nudges consume a single authorization exactly once', { skip }, async () => {
  const record = await createDispatch(db, message('m1'))
  assert.equal((await createDispatch(db, message('m1'))).id, record.id)
  const results = await Promise.all(Array.from({ length: 10 }, () => beginDelivery(db, record.id)))
  const attempts = results.filter(Boolean)
  assert.equal(attempts.length, 1)
  assert.equal(await finishDelivery(db, attempts[0], { status: 'delivered' }), true)
  assert.equal(await beginDelivery(db, record.id), null)
  assert.equal(await createDispatch(db, message('m1')), null)
  assert.equal(await beginDelivery(db, 'not-a-uuid'), null)
})

test('a late callback cannot finish the replacement delivery or clear its reaction', { skip }, async () => {
  const { id } = await createDispatch(db, message('crash'))
  const first = await beginDelivery(db, id)
  await backdate(id, 9)
  assert.equal(await beginDelivery(db, id), null)
  await backdate(id, 11)
  const current = await beginDelivery(db, id)
  assert.equal(current.attempts, 2)
  assert.equal(deliveryKey(current), deliveryKey(first))
  assert.equal(await setThinking(db, current, 'crash'), true)
  assert.equal(await setThinking(db, first, 'wrong'), false)
  assert.deepEqual(await pendingIndicators(db, first), [])
  assert.equal(await finishDelivery(db, first, { status: 'failed' }), false)
  assert.equal(await finishDelivery(db, current, { status: 'delivered' }), true)
  const [indicator] = await pendingIndicators(db, current)
  assert.equal(indicator.messageId, 'crash')
  await clearIndicator(db, indicator)
})

test('waiting on a dependency preserves the retry budget and cancellation stops an in-flight delivery', { skip }, async () => {
  const { id } = await createDispatch(db, task('waiting'))
  const first = await beginDelivery(db, id)
  assert.equal(await finishDelivery(db, first, { status: 'deferred', note: 'waiting' }), true)
  const next = await beginDelivery(db, id)
  assert.equal(next.attempts, 1)
  assert.equal(await finishDelivery(db, first, { status: 'delivered' }), false)
  await withdrawTaskDispatches(db, 'waiting', 'Cancelled')
  assert.equal(await setThinking(db, next, 'waiting'), false)
  assert.equal(await finishDelivery(db, next, { status: 'pending' }), false)
  assert.equal(await beginDelivery(db, id), null)
})

test('reopening a task needs a new authorization and a distinct Eve delivery', { skip }, async () => {
  const closed = await createDispatch(db, task('t1'))
  await finishDelivery(db, await beginDelivery(db, closed.id), { status: 'delivered' })
  assert.equal(await createDispatch(db, task('t1')), null)
  const reopened = await createDispatch(db, task('t1', 1))
  assert.notEqual(deliveryKey(reopened), deliveryKey(closed))
  assert.deepEqual((await pendingTaskDispatches(db, 'design')).map((record) => record.id), [reopened.id])
  assert.deepEqual(await pendingTaskDispatches(db, 'other'), [])
  await withdrawTaskDispatches(db, 't1', 'Cancelled')
  assert.equal(await beginDelivery(db, reopened.id), null)
  assert.deepEqual(await pendingTaskDispatches(db, 'design'), [])
})

test('admin retry of a failed delivery cannot revive another epoch or a delivered record', { skip }, async () => {
  const { id } = await createDispatch(db, task('retry'))
  const first = await beginDelivery(db, id)
  await finishDelivery(db, first, { status: 'failed', note: 'send error' })
  await retryTaskDispatch(db, 'retry', 1)
  assert.equal(await createDispatch(db, task('retry')), null)
  await retryTaskDispatch(db, 'retry', 0)
  const again = await beginDelivery(db, id)
  assert.equal(again.attempts, 1)
  assert.equal(await finishDelivery(db, first, { status: 'pending' }), false)
  assert.equal(await finishDelivery(db, again, { status: 'delivered' }), true)
  await retryTaskDispatch(db, 'retry', 0)
  assert.equal(await createDispatch(db, task('retry')), null)
})

test('thread authorization stays bound to its original channel and administrator', { skip }, async () => {
  const thread = { threadId: 'th1', channel: 'generale', adminUserId: 'u_admin' }
  const moved = { ...thread, channel: 'altro' }
  assert.equal(await isThreadAuthorized(db, thread), false)
  await authorizeThread(db, thread)
  await authorizeThread(db, moved)
  assert.equal(await isThreadAuthorized(db, thread), true)
  assert.equal(await isThreadAuthorized(db, moved), false)
  assert.equal(await isThreadAuthorized(db, { ...thread, adminUserId: 'someone-else' }), false)
  await assert.rejects(authorizeThread(db, { ...thread, threadId: 'x y' }))
  await assert.rejects(createDispatch(db, message('invalid/id')))
})

test('recovery pages include pending and stale deliveries exactly once across sub-millisecond ties', { skip }, async () => {
  const ids = []
  for (let i = 0; i < 5; i++) ids.push((await createDispatch(db, message(`p${i}`))).id)
  await db.query(
    `UPDATE "dev_agent_dispatch"
        SET "createdAt" = '2026-01-01 00:00:00.123+00'::timestamptz + array_position($1::text[], "id") * interval '7 microseconds'
      WHERE "id" = ANY($1)`,
    [[...ids].sort().reverse()],
  )
  await finishDelivery(db, await beginDelivery(db, ids[0]), { status: 'delivered' })
  await beginDelivery(db, ids[1])
  await beginDelivery(db, ids[2])
  await backdate(ids[2], 11)
  const first = await openDispatches(db, { limit: 2 })
  assert.equal(first.length, 2)
  const second = await openDispatches(db, { limit: 2, after: first.at(-1) })
  assert.deepEqual([...first, ...second].map((row) => row.id).sort(), ids.slice(2).sort())
})

test('a failed removal leaves its indicator for cleanup without clearing a newer attempt', { skip }, async () => {
  const first = await beginDelivery(db, (await createDispatch(db, message('k1', 'thk'))).id)
  const second = await beginDelivery(db, (await createDispatch(db, message('k2', 'thk'))).id)
  await setThinking(db, first, 'k1')
  await setThinking(db, second, 'k2')
  const [late] = await pendingIndicators(db, first)
  await backdate(first.id, 61)
  const retry = await beginDelivery(db, first.id)
  await setThinking(db, retry, 'k1')
  await clearIndicator(db, late)
  const [current] = await pendingIndicators(db, retry)
  assert.equal(current.messageId, 'k1')
  await clearIndicator(db, current)
  assert.deepEqual(await pendingIndicators(db, retry), [])
  assert.deepEqual(await pendingIndicators(db, { olderThanMs: 3600_000 }), [])
  await backdate(second.id, 61)
  const [stale] = await pendingIndicators(db, { olderThanMs: 3600_000 })
  assert.equal(stale.messageId, 'k2')
  await clearIndicator(db, stale)
  assert.deepEqual(await pendingIndicators(db, { olderThanMs: 3600_000 }), [])
})

test('late claim saves, renewals and releases cannot replace a newer proof or shorten its lease', { skip }, async () => {
  const first = await beginTask(db, 'c1', 2)
  const second = await beginTask(db, 'c1', 3)
  const old = { taskId: 'c1', threadId: 'c1', dispatchId: first.id, epoch: 3, token: 'old', until: new Date(300_000), leaseSeconds: 300 }
  const current = { ...old, dispatchId: second.id, epoch: 4, token: 'current' }
  assert.equal(await saveClaim(db, old, first.attempt), true)
  assert.equal(await saveClaim(db, current, second.attempt), true)
  assert.equal(await saveClaim(db, old, first.attempt), false)
  assert.equal(await dropClaim(db, old.taskId, old.epoch), false)
  await renewedClaim(db, current, new Date(600_000))
  await renewedClaim(db, current, new Date(500_000))
  await renewedClaim(db, old, new Date(700_000))
  const stored = await claimForThread(db, current.threadId)
  assert.equal(stored.token, current.token)
  assert.deepEqual(stored.until, new Date(600_000))
  assert.equal(await dropClaim(db, current.taskId, current.epoch), true)
  assert.equal(await claimForThread(db, current.threadId), null)
})

test('publications keep every file with its old and new bytes, and only pending ones are invalidated', { skip }, async () => {
  const bytes = (text) => new TextEncoder().encode(text)
  const files = [
    { path: 'z.bin', status: 'M', oldSha: 'b'.repeat(40), mode: '100644', sha: 'c'.repeat(40), oldContent: bytes('old\n'), content: new Uint8Array([0, 255, 92]) },
    { path: 'empty.sh', status: 'A', oldSha: null, mode: '100755', sha: 'e'.repeat(40), oldContent: null, content: new Uint8Array() },
    { path: 'gone.txt', status: 'D', oldSha: 'd'.repeat(40), mode: null, sha: null, oldContent: bytes('x'), content: null },
  ]
  const draft = { threadId: 'p1', base: 'a'.repeat(40), title: 'T', body: 'B', files }
  const first = await createPublication(db, draft)
  assert.equal(first.status, 'pending')
  assert.deepEqual(await publicationFiles(db, first.id), files)
  await markPublished(db, first.id, 'https://github.com/x/pull/1')
  const second = await createPublication(db, draft)
  await invalidatePublications(db, 'p1')
  const published = await getPublication(db, first.id)
  assert.equal(published.status, 'published')
  assert.equal(published.pullUrl, 'https://github.com/x/pull/1')
  assert.equal((await getPublication(db, second.id)).status, 'invalidated')
  assert.equal(await getPublication(db, 'not-a-uuid'), null)
})

test('a withdrawn assignment can be authorized anew before any claim, without reviving its previous attempt', { skip }, async () => {
  const old = await beginTask(db, 'reassigned', 0)
  await withdrawTaskDispatches(db, 'reassigned', 'Reassigned')
  const replacement = await createDispatch(db, task('reassigned'))
  assert.notEqual(replacement.id, old.id)
  assert.equal((await createDispatch(db, task('reassigned'))).id, replacement.id)
  const late = { taskId: 'reassigned', threadId: 'reassigned', dispatchId: old.id, epoch: 1, token: 'late', until: new Date(), leaseSeconds: 300 }
  assert.equal(await saveClaim(db, late, old.attempt), false)
  assert.equal(await finishDelivery(db, old, { status: 'pending', releasedEpoch: 1 }), false)
  assert.equal(await beginDelivery(db, old.id), null)
  assert.equal((await beginDelivery(db, replacement.id)).taskEpoch, 0)
})

test('a failed send retries the same Eve delivery at the released Board epoch', { skip }, async () => {
  const first = await beginTask(db, 'released', 0)
  await finishDelivery(db, first, { status: 'pending', releasedEpoch: 1 })
  const manual = await createDispatch(db, task('released', 1))
  assert.equal(manual.id, first.id)
  const next = await beginDelivery(db, manual.id)
  assert.equal(deliveryKey(next), deliveryKey(first))
  assert.equal(next.taskEpoch, 1)
  assert.equal(next.attempts, 2)
  await finishDelivery(db, next, { status: 'failed', releasedEpoch: 2 })
  await retryTaskDispatch(db, 'released', 2)
  assert.equal((await beginDelivery(db, first.id)).taskEpoch, 2)
})

test('only an explicit retry can renew task authority after expiry, failure or refusal', { skip }, async () => {
  for (const status of ['pending', 'expired', 'failed', 'refused']) {
    const id = 'old-' + status
    const record = await createDispatch(db, task(id, 4))
    if (status !== 'pending') await finishDelivery(db, await beginDelivery(db, record.id), { status })
    await db.query(`UPDATE "dev_agent_dispatch" SET "createdAt" = now() - interval '8 days' WHERE id = $1`, [record.id])
    const automatic = await createDispatch(db, task(id, 4))
    assert.ok(!automatic || isExpired(automatic))
    await retryTaskDispatch(db, id, 4)
    const renewed = await beginDelivery(db, record.id)
    assert.equal(isExpired(renewed), false)
    assert.equal(renewed.attempts, 1)
    await finishDelivery(db, renewed, { status: 'delivered' })
  }
})

test('resuming a blocked task stays bound to its epoch through claim errors and withdrawal', { skip }, async () => {
  const { id } = await createDispatch(db, message('resume', 'blocked'))
  const first = await beginDelivery(db, id)
  assert.equal(await bindTaskResume(db, first, 3), true)
  await finishDelivery(db, first, { status: 'pending', note: 'claim unavailable' })
  const retry = await beginDelivery(db, id)
  assert.equal(retry.taskEpoch, 3)
  await withdrawTaskDispatches(db, 'blocked', 'Cancelled')
  assert.equal(await setThinking(db, retry, 'resume'), false)
  assert.equal(await finishDelivery(db, retry, { status: 'delivered' }), false)
})

test('an earlier assignment cannot remove the replacement indicator on the same message', { skip }, async () => {
  const first = await beginTask(db, 'again', 0)
  await setThinking(db, first, 'again')
  await withdrawTaskDispatches(db, 'again', 'Reassigned')
  const current = await beginTask(db, 'again', 0)
  await setThinking(db, current, 'again')
  assert.deepEqual(await pendingIndicators(db, first), [])
  assert.equal((await pendingIndicators(db, current))[0].messageId, 'again')
})
