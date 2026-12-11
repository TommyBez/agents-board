import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { claimForThread, replaceExpiredClaim } from '../../lib/dev-agent/claim-store.ts'
import { withdrawTaskDispatches } from '../../lib/dev-agent/records.ts'
import { storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { claimDue, claimTask, ReleasedClaimError, settleClaim } from './claims.ts'

const { db, skip } = await testDatabase()
before(async () => {
  if (!skip) await db.query(`INSERT INTO "user" ("id", "name", "email") VALUES ('u_admin', 'Anna', 'anna@example.com')`)
})
const proof = (id) => ({ taskId: id, threadId: id, dispatchId: null, epoch: 2, token: 'old', until: new Date(0), leaseSeconds: 300 })
const ready = { state: 'ready', epoch: 2, for: 'team+dev' }
const complete = { action: 'complete', text: 'Ready for review' }
const lost = async () => { throw Object.assign(new Error('lease expired'), { code: 'claim_lost' }) }

test('renewal starts in the last third of the actual lease', () => {
  const now = 1_000_000
  assert.equal(claimDue({ until: new Date(now + 100_001), leaseSeconds: 300 }, now), false)
  assert.equal(claimDue({ until: new Date(now + 100_000), leaseSeconds: 300 }, now), true)
  assert.equal(claimDue({ until: new Date(now + 60_000), leaseSeconds: 90 }, now), false)
})

test('a change of epoch or reservation while claiming releases the unintended lease', async () => {
  const root = { id: 'm1', task: ready }
  const writable = { query: async () => ({ rowCount: 1 }) }
  for (const [epoch, reservation] of [[4, 'team+dev'], [3, 'other+dev']]) {
    let released = false
    const receipt = {
      epoch, token: 'new', until: new Date().toISOString(), task: { task: { for: reservation } },
      release: async () => { released = true },
    }
    await assert.rejects(claimTask(writable, { tasks: { claim: async () => receipt } }, root, { id: 'dispatch', attempt: 'unused' }))
    assert.equal(released, true)
  }
})

test('a failed claim write allows retry at the new epoch only after Board confirms release', async () => {
  const failure = new Error('write failed')
  const db = { query: async () => { throw failure } }
  const root = { id: 'm1', task: ready }
  const attempt = { id: 'dispatch', attempt: 'write' }
  const claim = (release) => claimTask(db, {
    tasks: { claim: async () => ({ epoch: 3, token: 'proof', until: new Date(), task: root, release }) },
  }, root, attempt)
  let released = false
  await assert.rejects(claim(async () => { released = true }), (error) =>
    released && error instanceof ReleasedClaimError && error.epoch === 3 && error.cause === failure)
  const lost = new Error('release failed')
  await assert.rejects(claim(async () => { throw lost }), (error) => error === lost)
})

test('a Board outage is not treated as an expired lease', async () => {
  const unavailable = new Error('unavailable')
  const board = { tasks: { held: () => ({ complete: async () => { throw unavailable } }) } }
  await assert.rejects(settleClaim({}, board, proof('outage'), complete), unavailable)
})

test('settlement can reclaim the same expired reservation with or without a Board scheduler', { skip }, async () => {
  for (const task of [ready, { ...ready, state: 'claimed', claim: { until: new Date(0).toISOString() } }]) {
    const id = task.state
    const claim = await storeClaim(db, proof(id))
    const completed = []
    const board = {
      thread: async () => ({ message: { id, task } }),
      tasks: {
        claim: async () => ({ epoch: 3, token: 'new', until: new Date(Date.now() + 300_000).toISOString(), task: { task } }),
        held: (taskId, { token, epoch }) => ({
          complete: token === 'old' ? lost : async (text) => completed.push({ taskId, epoch, token, text }),
        }),
      },
    }
    assert.equal(await settleClaim(db, board, claim, complete), true)
    assert.deepEqual(completed, [{ taskId: id, epoch: 3, token: 'new', text: complete.text }])
    assert.equal(await claimForThread(db, id), null)
  }
})

test('late settlement leaves a new holder, live lease, blocked task or reassignment alone', { skip }, async () => {
  const tasks = [
    { ...ready, epoch: 3 },
    { ...ready, state: 'claimed', claim: { until: new Date(Date.now() + 300_000).toISOString() } },
    { ...ready, state: 'blocked' },
    { ...ready, for: 'team+other' },
  ]
  for (const [index, task] of tasks.entries()) {
    const id = `m${index}`
    const claim = await storeClaim(db, proof(id))
    if (task.epoch === 3) await storeClaim(db, { ...claim, epoch: 3, token: 'current' })
    const board = { thread: async () => ({ message: { id, task } }), tasks: { held: () => ({ complete: lost }) } }
    assert.equal(await settleClaim(db, board, claim, complete), false)
    const stored = await claimForThread(db, id)
    if (task.epoch === 3) assert.equal(stored.token, 'current')
    else assert.equal(stored, null)
  }
})

test('blocking preserves the approval reason and both blocking and failing relinquish the claim', { skip }, async () => {
  const events = []
  const board = {
    tasks: {
      held: (id) => ({
        block: async (text, { kind }) => events.push({ id, text, kind }),
        fail: async (text) => events.push({ id, text }),
      }),
    },
  }
  const block = { action: 'block', text: 'Publish?', kind: 'awaiting_approval' }
  const fail = { action: 'fail', text: 'No permission' }
  for (const outcome of [block, fail]) {
    const claim = await storeClaim(db, proof(outcome.action))
    assert.equal(await settleClaim(db, board, claim, outcome), true)
    assert.equal(await claimForThread(db, claim.threadId), null)
  }
  assert.deepEqual(events, [{ id: 'block', text: 'Publish?', kind: 'awaiting_approval' }, { id: 'fail', text: 'No permission' }])
})

test('a late turn cannot reclaim a withdrawn reservation after reassignment at the same epoch', { skip }, async () => {
  const id = 'returned'
  const previous = await storeClaim(db, proof(id))
  await withdrawTaskDispatches(db, id, 'Removed')
  const board = {
    thread: async () => ({ message: { id, task: ready } }),
    tasks: { held: () => ({ complete: lost }), claim: () => assert.fail('the earlier turn cannot reclaim') },
  }
  assert.equal(await settleClaim(db, board, previous, complete), false)
  assert.equal(await replaceExpiredClaim(db, previous, { ...previous, epoch: 3, token: 'late' }), false)
  assert.equal(await claimForThread(db, id), null)
})
