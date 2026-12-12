import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyMemberAction } from './member-access.ts'

test('a failed suspension cleanup cannot restore old access when the administrator tries to reactivate', async (t) => {
  t.mock.method(console, 'error', () => {})
  let banned = false
  let grant = true
  let scheduled = true
  let unavailable = 'oauth'
  const change = (action) => applyMemberAction(banned, action, {
    async suspend() { banned = true },
    async revoke() {
      if (unavailable === 'oauth') throw new Error('OAuth unavailable')
      grant = false
      if (unavailable === 'board') throw new Error('Board unavailable')
      scheduled = false
    },
    async reactivate() { banned = false },
  })

  const failed = await change('suspend')
  assert.equal(failed.ok, false)
  assert.equal(failed.reason, 'revoke_failed')
  assert.equal(banned, true)
  assert.equal(grant, true)

  unavailable = 'board'
  assert.equal((await change('reactivate')).ok, false)
  assert.equal(banned, true)
  assert.equal(grant, false)
  assert.equal(scheduled, true)

  unavailable = null
  assert.equal((await change('reactivate')).ok, true)
  assert.equal(banned, false)
  assert.equal(scheduled, false)
})

test('retrying revocation removes old grants without lifting the suspension', async () => {
  let banned = true
  let grant = true
  const result = await applyMemberAction(banned, 'revoke', {
    async suspend() { assert.fail('The member is already suspended') },
    async revoke() { grant = false },
    async reactivate() { banned = false },
  })
  assert.equal(result.ok, true)
  assert.equal(grant, false)
  assert.equal(banned, true)
})

test('stale or unknown actions leave the current account and its grants untouched', async () => {
  let changes = 0
  const change = async () => { changes++ }
  for (const [banned, action] of [[false, 'revoke'], [false, 'reactivate'], [true, 'suspend'], [true, 'unknown'], [true, null]]) {
    const result = await applyMemberAction(banned, action, { suspend: change, revoke: change, reactivate: change })
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'unavailable')
    assert.equal(changes, 0)
  }
})
