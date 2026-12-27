import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { before, test } from 'node:test'

import { BoardError } from '@vercel/board'

import { claimForTask, replaceExpiredClaim, withdrawTaskDispatches } from '../../lib/dev-agent/records.ts'
import { MAX_LEASE_SECONDS } from '../../lib/tasks/limits.ts'
import { beginTask, storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { claimDue, claimTask, ReleasedClaimError, settleClaim } from './claims.ts'

const { db } = await testDatabase()
const { drizzle } = createRequire(import.meta.url)('drizzle-orm/node-postgres')
before(async () => await createMember(db, 'admin'))
const proof = (id) => ({ taskId: id, epoch: 2, token: 'old', until: new Date(0) })
const ready = { state: 'ready', epoch: 2, for: 'team+dev' }
const complete = { action: 'complete', text: 'Ready for review' }
const lost = async () => await Promise.reject(new BoardError('claim_lost', 'lease expired', 409))

test('a fresh lease is left alone, while one about to expire or already expired is due for renewal', () => {
  const now = Date.now()
  const due = (seconds) => claimDue({ until: new Date(now + seconds * 1000) }, now)
  assert.equal(due(MAX_LEASE_SECONDS), false)
  assert.equal(due(MAX_LEASE_SECONDS / 10), true)
  assert.equal(due(-1), true)
})

test('a change of epoch or reservation while claiming releases the unintended lease', async () => {
  await Promise.all(
    [
      ['newer-epoch', 4, 'team+dev'],
      ['other-holder', 3, 'other+dev'],
    ].map(async ([id, epoch, reservation]) => {
      const attempt = await beginTask(db, id, ready.epoch)
      let released = false
      const receipt = {
        epoch,
        token: 'new',
        until: new Date().toISOString(),
        task: { task: { for: reservation } },
        release: () => {
          released = true
        },
      }
      await assert.rejects(claimTask(db, { tasks: { claim: () => receipt } }, { id, task: ready }, attempt))
      assert.equal(released, true)
      assert.equal(await claimForTask(db, id), null)
    })
  )
})

test('a failed claim write allows retry at the new epoch only after Board confirms release', async () => {
  const failure = new Error('write failed')
  const failingDb = drizzle({ query: async () => await Promise.reject(failure) })
  const root = { id: 'm1', task: ready }
  const attempt = { id: 'dispatch', attempt: 'write' }
  const claim = async (release) =>
    await claimTask(
      failingDb,
      {
        tasks: { claim: () => ({ epoch: 3, token: 'proof', until: new Date(Date.now() + 300_000), task: root, release }) },
      },
      root,
      attempt
    )
  let released = false
  await assert.rejects(
    claim(() => {
      released = true
    }),
    (error) => released && error instanceof ReleasedClaimError && error.epoch === 3 && error.cause === failure
  )
  const releaseFailure = new Error('release failed')
  await assert.rejects(
    claim(async () => await Promise.reject(releaseFailure)),
    (error) => error === releaseFailure
  )
})

test('a claim answered after its lease is not stored, and allows retry at the epoch it used', async () => {
  const root = { id: 'slow', task: ready }
  const attempt = await beginTask(db, root.id, ready.epoch)
  const claim = () => ({ epoch: 3, token: 'late', until: new Date(Date.now() - 1).toISOString(), task: root, release: lost })
  await assert.rejects(
    claimTask(db, { tasks: { claim } }, root, attempt),
    (error) => error instanceof ReleasedClaimError && error.epoch === 3
  )
  assert.equal(await claimForTask(db, root.id), null)
})

test('a Board outage is not treated as an expired lease', async () => {
  const unavailable = new Error('unavailable')
  const board = {
    tasks: {
      held: () => ({
        complete: async () => await Promise.reject(unavailable),
      }),
    },
  }
  await assert.rejects(settleClaim(db, board, proof('outage'), complete), unavailable)
})

test('settlement can reclaim the same expired reservation with or without a Board scheduler', async () => {
  await Promise.all(
    [ready, { ...ready, state: 'claimed', claim: { until: new Date(0).toISOString() } }].map(async (task) => {
      const id = task.state
      const claim = await storeClaim(db, proof(id))
      const completed = []
      const board = {
        thread: () => ({ message: { id, task } }),
        tasks: {
          claim: () => ({ epoch: 3, token: 'new', until: new Date(Date.now() + 300_000).toISOString(), task: { task } }),
          held: (taskId, { token, epoch }) => ({
            complete: token === 'old' ? lost : (text) => completed.push({ taskId, epoch, token, text }),
          }),
        },
      }
      assert.equal(await settleClaim(db, board, claim, complete), true)
      assert.deepEqual(completed, [{ taskId: id, epoch: 3, token: 'new', text: complete.text }])
      assert.equal(await claimForTask(db, id), null)
    })
  )
})

test('late settlement leaves a new holder, live lease, blocked task or reassignment alone', async () => {
  const tasks = [
    { ...ready, epoch: 3 },
    { ...ready, state: 'claimed', claim: { until: new Date(Date.now() + 300_000).toISOString() } },
    { ...ready, state: 'blocked' },
    { ...ready, for: 'team+other' },
  ]
  await Promise.all(
    tasks.map(async (task, index) => {
      const id = `m${index}`
      const claim = await storeClaim(db, proof(id))
      if (task.epoch === 3) {
        await storeClaim(db, { ...claim, epoch: 3, token: 'current' })
      }
      const board = { thread: () => ({ message: { id, task } }), tasks: { held: () => ({ complete: lost }) } }
      assert.equal(await settleClaim(db, board, claim, complete), false)
      const stored = await claimForTask(db, id)
      if (task.epoch === 3) {
        assert.equal(stored.token, 'current')
      } else {
        assert.equal(stored, null)
      }
    })
  )
})

test('blocking keeps the kind of the stop, and both blocking and failing relinquish the claim', async () => {
  const events = []
  const board = {
    tasks: {
      held: (id) => ({
        block: (text, { kind }) => events.push({ id, text, kind }),
        fail: (text) => events.push({ id, text }),
      }),
    },
  }
  const question = { action: 'block', text: 'Which title?', kind: 'needs_input' }
  const decision = { action: 'block', text: 'Publish?', kind: 'awaiting_approval' }
  const fail = { action: 'fail', text: 'No permission' }
  await Array.fromAsync([question, decision, fail], async (outcome) => {
    const claim = await storeClaim(db, proof(outcome.kind ?? outcome.action))
    assert.equal(await settleClaim(db, board, claim, outcome), true)
    assert.equal(await claimForTask(db, claim.taskId), null)
  })
  assert.deepEqual(events, [
    { id: 'needs_input', text: 'Which title?', kind: 'needs_input' },
    { id: 'awaiting_approval', text: 'Publish?', kind: 'awaiting_approval' },
    { id: 'fail', text: 'No permission' },
  ])
})

test('a cancelled turn gives the task back once, even after its claim is gone', async () => {
  const claim = await storeClaim(db, proof('cancelled'))
  const released = []
  const board = {
    tasks: {
      held: (id, { epoch }) => ({
        release: async () => {
          if (released.length > 0) {
            await lost()
          }
          released.push({ id, epoch })
        },
      }),
    },
  }
  assert.equal(await settleClaim(db, board, claim, { action: 'release' }), true)
  assert.equal(await claimForTask(db, claim.taskId), null)
  assert.equal(await settleClaim(db, board, claim, { action: 'release' }), false)
  const lapsed = await storeClaim(db, proof('lapsed'))
  assert.equal(await settleClaim(db, board, lapsed, { action: 'release' }), false)
  assert.equal(await claimForTask(db, lapsed.taskId), null)
  assert.deepEqual(released, [{ id: claim.taskId, epoch: claim.epoch }])
})

test('a late turn cannot reclaim a withdrawn reservation after reassignment at the same epoch', async () => {
  const id = 'returned'
  const previous = await storeClaim(db, proof(id))
  await withdrawTaskDispatches(db, id, 'Removed')
  const board = {
    thread: () => ({ message: { id, task: ready } }),
    tasks: { held: () => ({ complete: lost }), claim: () => assert.fail('the earlier turn cannot reclaim') },
  }
  assert.equal(await settleClaim(db, board, previous, complete), false)
  assert.equal(await replaceExpiredClaim(db, previous, { ...previous, epoch: 3, token: 'late' }), false)
  assert.equal(await claimForTask(db, id), null)
})
