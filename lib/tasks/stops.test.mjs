import assert from 'node:assert/strict'
import { test } from 'node:test'

import { stopOf } from './stops.ts'

const LATER = new Date(Date.now() + 60_000)
const OVER = new Date(Date.now() - 60_000)

const blocked = (kind, labels = {}) => ({ labels, task: { state: 'blocked', blocked: { kind, reason: 'Procediamo?' } } })
const decision = (status, expiresAt = LATER) => ({ status, expiresAt, handle: 'anna' })
const formal = blocked('awaiting_approval')

test('a task stopped for a decision waits for the referente, then for the delivery, then for a new proposal', () => {
  for (const status of ['preparing', 'waiting']) {
    assert.deepEqual(stopOf(formal, decision(status)), { kind: 'decision', waitsFor: 'anna' })
  }
  assert.deepEqual(stopOf(formal, decision('answered')), { kind: 'delivery', waitsFor: null })
  for (const row of [undefined, decision('waiting', OVER), decision('revision'), decision('superseded')]) {
    assert.deepEqual(stopOf(formal, row), { kind: 'proposal', waitsFor: null })
  }
})

test('every other stop is a question for the person named, except an edit of the text', () => {
  assert.deepEqual(stopOf(blocked('needs_input', { attende: 'luca' })), { kind: 'question', waitsFor: 'luca' })
  assert.deepEqual(stopOf(blocked('scelta_colore')), { kind: 'question', waitsFor: null })
  assert.deepEqual(stopOf(blocked('edited', { attende: 'luca' })), { kind: 'edited', waitsFor: null })
})

test('a task that is not stopped waits for nobody, whatever its label or its last decision say', () => {
  for (const state of ['waiting', 'ready', 'claimed', 'completed', 'failed', 'canceled']) {
    assert.equal(stopOf({ labels: { attende: 'luca' }, task: { state, blocked: null } }, decision('answered')), null, state)
  }
})
