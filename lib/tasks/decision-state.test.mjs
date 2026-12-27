import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decisionOutcome } from './decision-state.ts'

test('the history names what became of a decision, and a withdrawal counts more than an answer never delivered', () => {
  assert.equal(decisionOutcome({ choice: 'limit', status: 'resumed' }), 'Con limiti')
  assert.equal(decisionOutcome({ choice: 'accept', status: 'withdrawn' }), 'Ritirata')
  assert.equal(decisionOutcome({ choice: null, status: 'superseded' }), 'Superata')
  assert.equal(decisionOutcome({ choice: null, status: 'waiting' }), 'In attesa')
})
