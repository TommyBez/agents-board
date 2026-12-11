// Run with: TEST_DATABASE_URL=postgres://… node --test lib/dev-agent/records.test.mjs
// Needs an empty scratch database: it creates the tables (scripts/create-dev-agent-tables.cjs) and a
// minimal "user" table, and deletes its rows when done. Skipped without TEST_DATABASE_URL.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import {
  attemptKey,
  authorizeThread,
  beginDelivery,
  claimDue,
  claimForThread,
  createDispatch,
  dispatchKey,
  dropClaim,
  finishDelivery,
  isDispatchId,
  isExpired,
  openDispatches,
  pendingTaskDispatches,
  saveClaim,
  setThinking,
  takeThinking,
  threadAuthorization,
  withdrawTaskDispatches,
} from './records.ts'

const require = createRequire(import.meta.url)
const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL is not set'
let db

before(async () => {
  if (!url) return
  const { default: pg } = await import('pg')
  db = new pg.Pool({ connectionString: url, max: 4 })
  await db.query(`CREATE TABLE IF NOT EXISTS public."user" ("id" text PRIMARY KEY)`)
  for (const statement of require('../../scripts/create-dev-agent-tables.cjs').statements) await db.query(statement)
  await db.query(`TRUNCATE "dev_agent_claim", "dev_agent_thread", "dev_agent_dispatch" CASCADE`)
  await db.query(`INSERT INTO "user" ("id") VALUES ('u_admin') ON CONFLICT DO NOTHING`)
})

after(async () => {
  if (!db) return
  await db.query(`TRUNCATE "dev_agent_claim", "dev_agent_thread", "dev_agent_dispatch" CASCADE`)
  await db.end()
})

const message = (id, extra = {}) => ({ kind: 'message', adminUserId: 'u_admin', messageId: id, threadId: extra.threadId ?? id, channel: 'generale', ...extra })

test('pure helpers', () => {
  assert.equal(dispatchKey('task', '7', 2), 'task:7:2')
  assert.equal(dispatchKey('message', '7', null), 'message:7')
  assert.equal(isDispatchId('00000000-0000-4000-8000-000000000000'), true)
  assert.equal(isDispatchId('7'), false)
  assert.equal(isDispatchId({ id: 'x' }), false)
  assert.equal(attemptKey({ id: 'x', attempts: 2 }), 'bacheca:dispatch:x:2')
  const now = Date.now()
  assert.equal(isExpired({ kind: 'message', createdAt: new Date(now - 25 * 3600_000) }, now), true)
  assert.equal(isExpired({ kind: 'message', createdAt: new Date(now - 3600_000) }, now), false)
  assert.equal(isExpired({ kind: 'task', createdAt: new Date(now - 6 * 86400_000) }, now), false)
  assert.equal(claimDue({ until: new Date(now + 60_000), leaseSeconds: 300 }, now), true)
  assert.equal(claimDue({ until: new Date(now + 200_000), leaseSeconds: 300 }, now), false)
})

test('a dispatch is consumed exactly once, whoever replays it', { skip }, async () => {
  const record = await createDispatch(db, message('m1'))
  assert.ok(record)
  assert.equal(record.status, 'pending')
  // The same request again is the same record while it's pending.
  assert.equal((await createDispatch(db, message('m1'))).id, record.id)

  // Ten concurrent deliveries: one wins.
  const results = await Promise.all(Array.from({ length: 10 }, () => beginDelivery(db, record.id)))
  assert.equal(results.filter(Boolean).length, 1)
  await finishDelivery(db, record.id, { status: 'delivered' })

  // A replayed nudge, and a re-created request, do nothing.
  assert.equal(await beginDelivery(db, record.id), null)
  assert.equal(await createDispatch(db, message('m1')), null)
  assert.equal(await beginDelivery(db, 'not-a-uuid'), null)
})

test('a crashed delivery is taken again only once stale, and a waiting task gives its attempt back', { skip }, async () => {
  const record = await createDispatch(db, message('m2'))
  const first = await beginDelivery(db, record.id)
  assert.equal(first.attempts, 1)
  assert.equal(await beginDelivery(db, record.id), null)
  // Stale after 0 ms: another process may take it.
  const retaken = await beginDelivery(db, record.id, 0)
  assert.equal(retaken.attempts, 2)
  await finishDelivery(db, record.id, { status: 'pending', undoAttempt: true })
  const again = await beginDelivery(db, record.id)
  assert.equal(again.attempts, 2)
  await finishDelivery(db, record.id, { status: 'refused', note: 'test' })
})

test('task records are bound to the epoch: a reopened task needs a new authorization', { skip }, async () => {
  const at0 = await createDispatch(db, { kind: 'task', adminUserId: 'u_admin', messageId: 't1', threadId: 't1', channel: 'design', taskEpoch: 0 })
  assert.equal(at0.key, 'task:t1:0')
  assert.ok(await beginDelivery(db, at0.id))
  await finishDelivery(db, at0.id, { status: 'delivered' })
  // Reopened (epoch 1 after Dev's claim): the old record is spent; only a new one (the admin's retry) runs.
  assert.equal(await createDispatch(db, { kind: 'task', adminUserId: 'u_admin', messageId: 't1', threadId: 't1', channel: 'design', taskEpoch: 0 }), null)
  const at1 = await createDispatch(db, { kind: 'task', adminUserId: 'u_admin', messageId: 't1', threadId: 't1', channel: 'design', taskEpoch: 1 })
  assert.ok(at1)
  assert.deepEqual((await pendingTaskDispatches(db, 'design')).map((r) => r.id), [at1.id])
  // Cancelled or taken away from Dev: withdrawn, never delivered.
  await withdrawTaskDispatches(db, 't1', 'Annullato')
  assert.equal(await beginDelivery(db, at1.id), null)
  assert.deepEqual(await pendingTaskDispatches(db, 'design'), [])
})

test('threads are opened by the administrator once, in one channel', { skip }, async () => {
  assert.equal(await threadAuthorization(db, 'th1'), null)
  await authorizeThread(db, { threadId: 'th1', channel: 'generale', adminUserId: 'u_admin' })
  await authorizeThread(db, { threadId: 'th1', channel: 'altro', adminUserId: 'u_admin' })
  assert.deepEqual(await threadAuthorization(db, 'th1'), { channel: 'generale', adminUserId: 'u_admin' })
  await assert.rejects(() => authorizeThread(db, { threadId: 'x y', channel: 'generale', adminUserId: 'u_admin' }))
  await assert.rejects(() => createDispatch(db, message("1' OR 1=1")))
})

test('open dispatches page through pending and stale ones only', { skip }, async () => {
  await db.query(`TRUNCATE "dev_agent_dispatch" CASCADE`)
  const ids = []
  for (let i = 0; i < 5; i++) ids.push((await createDispatch(db, message(`p${i}`))).id)
  // All in one millisecond, microseconds apart (the cursor goes through a JS Date).
  await db.query(`UPDATE "dev_agent_dispatch" SET "createdAt" = '2026-01-01 00:00:00.123+00'::timestamptz + (array_position($1::text[], "id") * 7) * interval '1 microsecond'`, [[...ids].reverse()])
  await beginDelivery(db, ids[0])
  await finishDelivery(db, ids[0], { status: 'delivered' })
  await beginDelivery(db, ids[1]) // delivering, not stale
  const firstPage = await openDispatches(db, { limit: 2 })
  assert.equal(firstPage.length, 2)
  const last = firstPage.at(-1)
  const secondPage = await openDispatches(db, { limit: 2, after: { createdAt: last.createdAt, id: last.id } })
  const seen = [...firstPage, ...secondPage].map((r) => r.id)
  assert.deepEqual(new Set(seen), new Set(ids.slice(2)))
  assert.equal((await openDispatches(db, { staleMs: 0 })).some((r) => r.id === ids[1]), true)
})

test('thinking indicators are taken once, by thread or by age', { skip }, async () => {
  const a = await createDispatch(db, message('k1', { threadId: 'thk' }))
  const b = await createDispatch(db, message('k2', { threadId: 'thk' }))
  await setThinking(db, a.id, 'k1')
  await setThinking(db, b.id, 'k2')
  const [one, two] = await Promise.all([takeThinking(db, { threadId: 'thk' }), takeThinking(db, { threadId: 'thk' })])
  assert.deepEqual([...one, ...two].sort(), ['k1', 'k2'])
  const c = await createDispatch(db, message('k3'))
  await setThinking(db, c.id, 'k3')
  assert.deepEqual(await takeThinking(db, { olderThanMs: 3600_000 }), [])
  assert.deepEqual(await takeThinking(db, { olderThanMs: 0 }), ['k3'])
})

test('claims: one per task, dropped only by the holder of that epoch', { skip }, async () => {
  const claim = { taskId: 'c1', threadId: 'c1', dispatchId: null, epoch: 3, token: 'secret', until: new Date(Date.now() + 300_000), leaseSeconds: 300 }
  await saveClaim(db, claim)
  assert.equal((await claimForThread(db, 'c1')).epoch, 3)
  assert.equal(await dropClaim(db, 'c1', 2), false)
  assert.equal(await dropClaim(db, 'c1', 3), true)
  assert.equal(await claimForThread(db, 'c1'), null)
})
