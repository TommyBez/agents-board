import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isFinished, isOpen, laneFor, needsReview } from './state.ts'

test('a live claim prevents reassignment without closing the task', () => {
  assert.equal(isOpen('claimed'), false)
  assert.equal(isFinished('claimed'), false)
  for (const state of ['waiting', 'blocked', 'ready']) assert.equal(isOpen(state), true)
  for (const state of ['canceled', 'completed', 'failed']) {
    assert.equal(isFinished(state), true)
    assert.equal(isOpen(state), false)
  }
})

test('a failed task needs a decision and boards show it on hold, like a blocked one', () => {
  for (const state of ['failed', 'blocked']) {
    assert.equal(needsReview(state), true)
    assert.equal(laneFor(state).name, 'In attesa')
  }
  assert.equal(needsReview('completed'), false)
})
