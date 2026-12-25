import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { claimForTask } from '../../lib/dev-agent/records.ts'
import { MAX_LEASE_SECONDS } from '../../lib/tasks/limits.ts'
import { beginTask, storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { claimDue, claimTask, settleClaim } from './claims.ts'

const { db } = await testDatabase()
await createMember(db, 'admin')
const { drizzle } = createRequire(import.meta.url)('drizzle-orm/node-postgres')
const proof = (id) => ({ taskId: id, epoch: 2, token: 'old', until: new Date(0) })
const ready = { state: 'ready', epoch: 2, for: 'team+dev' }
const complete = async (task) => await task.complete('Ready for review')
const failing = (reason) => async () => await Promise.reject(reason)

test('a fresh lease is left alone, while one about to expire or already expired is due for renewal', () => {
  const now = Date.now()
  const due = [MAX_LEASE_SECONDS, MAX_LEASE_SECONDS / 10, -1].map((left) => claimDue({ until: new Date(now + left * 1000) }, now))
  assert.deepEqual(due, [false, true, true])
})

test('a change of epoch or reservation while claiming releases the unintended lease', async (t) => {
  const isUnintended = async (id, epoch, reservation) => {
    const attempt = await beginTask(db, id, ready.epoch)
    const release = t.mock.fn()
    const receipt = { epoch, token: 'new', until: new Date().toISOString(), task: { task: { for: reservation } }, release }
    await assert.rejects(claimTask(db, { tasks: { claim: () => receipt } }, { id, task: ready }, attempt))
    assert.equal(release.mock.callCount(), 1)
    assert.equal(await claimForTask(db, id), null)
  }
  await isUnintended('newer-epoch', 4, 'team+dev')
  await isUnintended('other-holder', 3, 'other+dev')
})

test('a failed claim write allows retry at the new epoch only after Board confirms release', async (t) => {
  const failure = new Error('write failed')
  const failingDb = drizzle({ query: failing(failure) })
  const root = { id: 'm1', task: ready }
  const claim = async (release) => {
    const receipt = { epoch: 3, token: 'proof', until: new Date(Date.now() + 300_000), task: root, release }
    return await claimTask(failingDb, { tasks: { claim: () => receipt } }, root, { id: 'dispatch', attempt: 'write' })
  }
  const release = t.mock.fn()
  await assert.rejects(claim(release), { name: 'ReleasedClaimError', epoch: 3, cause: failure })
  assert.equal(release.mock.callCount(), 1)
  const releaseFailure = new Error('release failed')
  await assert.rejects(claim(failing(releaseFailure)), releaseFailure)
})

test('a Board outage is not treated as an expired lease', async () => {
  const unavailable = new Error('unavailable')
  const board = { tasks: { held: () => ({ complete: failing(unavailable) }) } }
  await assert.rejects(settleClaim(db, board, proof('outage'), complete), unavailable)
})

const lost = failing(new BoardError('claim_lost', 'lease expired', 409))

test('a settlement that takes again its own expired claim leaves no claim behind', async (t) => {
  const claim = await storeClaim(db, proof('expired'))
  const settle = t.mock.fn()
  const lease = { epoch: 3, token: 'new', until: new Date(Date.now() + 300_000).toISOString(), task: { task: ready } }
  const board = {
    thread: () => ({ message: { id: 'expired', task: ready } }),
    tasks: { claim: () => lease, held: (_, { token }) => ({ complete: token === 'new' ? settle : lost }) },
  }
  assert.equal(await settleClaim(db, board, claim, complete), true)
  assert.equal(settle.mock.callCount(), 1)
  assert.equal(await claimForTask(db, 'expired'), null)
})

test('late settlement leaves a new holder, live lease, blocked task or reassignment alone', async () => {
  const tasks = [
    { ...ready, epoch: 3 },
    { ...ready, state: 'claimed', claim: { until: new Date(Date.now() + 300_000).toISOString() } },
    { ...ready, state: 'blocked' },
    { ...ready, for: 'team+other' },
  ]
  await Array.fromAsync(tasks, async (task, index) => {
    const id = `m${index}`
    const claim = await storeClaim(db, proof(id))
    if (task.epoch === 3) {
      await storeClaim(db, { ...claim, epoch: 3, token: 'current' })
    }
    const board = { thread: () => ({ message: { id, task } }), tasks: { held: () => ({ complete: lost }) } }
    assert.equal(await settleClaim(db, board, claim, complete), false)
    const stored = await claimForTask(db, id)
    assert.equal(stored?.token, task.epoch === 3 ? 'current' : undefined)
  })
})
