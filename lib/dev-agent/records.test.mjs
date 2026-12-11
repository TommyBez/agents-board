// Run with: TEST_DATABASE_URL=postgres://… node --test lib/dev-agent/records.test.mjs
// Works in its own schema (records_test) of that database: it applies every Drizzle migration (drizzle/)
// there, and drops the schema when done, so the app's own tables (pnpm db:reset) and the other DB tests
// are untouched. Skipped without TEST_DATABASE_URL.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import {
  authorizeThread,
  beginDelivery,
  claimDue,
  claimForThread,
  createDispatch,
  deliveryKey,
  dispatchKey,
  dropClaim,
  finishDelivery,
  isDispatchId,
  isExpired,
  openDispatches,
  pendingTaskDispatches,
  retryFailedTaskDispatch,
  saveClaim,
  setThinking,
  takeThinking,
  threadAuthorization,
  withdrawTaskDispatches,
} from './records.ts'
import { createPublication, getPublication, invalidatePublications, markPublished, publicationFiles } from './publications.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL is not set'
const SCHEMA = 'records_test'
let db

before(async () => {
  if (!url) return
  const { default: pg } = await import('pg')
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`)
  await admin.query(`CREATE SCHEMA ${SCHEMA}`)
  await admin.end()
  db = new pg.Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` })
  const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) })
  for (const statement of migrations.flatMap((migration) => migration.sql)) {
    if (statement.trim()) await db.query(statement.replaceAll('"public".', `"${SCHEMA}".`).replaceAll('public.', `${SCHEMA}.`))
  }
  await db.query(`INSERT INTO "user" ("id", "name", "email") VALUES ('u_admin', 'Admin', 'admin@example.com')`)
})

after(async () => {
  if (!db) return
  await db.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`)
  await db.end()
})

const message = (id, extra = {}) => ({ kind: 'message', adminUserId: 'u_admin', messageId: id, threadId: extra.threadId ?? id, channel: 'generale', ...extra })

test('pure helpers', () => {
  assert.equal(dispatchKey('task', '7', 2), 'task:7:2')
  assert.equal(dispatchKey('message', '7', null), 'message:7')
  assert.equal(isDispatchId('00000000-0000-4000-8000-000000000000'), true)
  assert.equal(isDispatchId('7'), false)
  assert.equal(isDispatchId({ id: 'x' }), false)
  assert.equal(deliveryKey({ id: 'x' }), 'bacheca:dispatch:x')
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

test('a ready task whose delivery gave up runs again on the admin\'s retry; a delivered one does not', { skip }, async () => {
  const task = { kind: 'task', adminUserId: 'u_admin', messageId: 't2', threadId: 't2', channel: 'design', taskEpoch: 0 }
  const record = await createDispatch(db, task)
  assert.ok(await beginDelivery(db, record.id))
  await finishDelivery(db, record.id, { status: 'failed', note: 'send error' })
  assert.equal(await createDispatch(db, task), null)
  await retryFailedTaskDispatch(db, 't2', 0)
  const again = await createDispatch(db, task)
  assert.equal(again.id, record.id)
  assert.equal(again.attempts, 0)
  assert.ok(await beginDelivery(db, again.id))
  await finishDelivery(db, again.id, { status: 'delivered' })
  await retryFailedTaskDispatch(db, 't2', 0)
  assert.equal(await createDispatch(db, task), null)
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

test('publications keep every file with its old and new bytes, and only pending ones are invalidated', { skip }, async () => {
  const bytes = (text) => new TextEncoder().encode(text)
  const files = [
    { path: 'a.txt', status: 'M', oldSha: 'b'.repeat(40), mode: '100644', sha: 'c'.repeat(40), oldContent: bytes('old\n'), content: bytes('new\n') },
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
  assert.equal((await getPublication(db, first.id)).status, 'published')
  assert.equal((await getPublication(db, second.id)).status, 'invalidated')
  assert.equal(await getPublication(db, 'not-a-uuid'), null)
})
