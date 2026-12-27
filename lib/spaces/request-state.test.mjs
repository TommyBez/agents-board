import assert from 'node:assert/strict'
import { test } from 'node:test'

import { requestProgress, requestState } from './request-state.ts'

const root = (state, kind, labels = {}) => ({ labels, task: { state, blocked: kind ? { kind, reason: '' } : null } })
const decision = (status) => ({ status, expiresAt: new Date(Date.now() + 60_000), deciderId: 'user-anna', handle: 'anna' })
const formal = root('blocked', 'awaiting_approval')
const seen = (task, row, viewer) => {
  const progress = requestProgress(task, row, viewer)
  return { label: requestState(progress).label, decides: progress.decides }
}

test('only the referente sees that the decision is theirs, until the answer is used', () => {
  assert.deepEqual(seen(formal, decision('waiting'), 'user-anna'), { label: 'Decidi tu', decides: true })
  assert.deepEqual(seen(formal, decision('waiting'), 'user-luca'), { label: 'Attende decisione da @anna', decides: false })
  assert.deepEqual(seen(formal, decision('preparing'), 'user-anna'), { label: 'Attende decisione da @anna', decides: false })
  assert.deepEqual(seen(formal, decision('answered'), 'user-anna'), { label: 'Ripresa in attesa', decides: true })
  assert.deepEqual(seen(root('ready'), decision('answered'), 'user-anna'), { label: 'Da prendere', decides: true })
})

test('a stopped request says what it waits for', () => {
  assert.equal(seen(formal, decision('revision'), 'user-anna').label, 'Serve una nuova proposta')
  assert.equal(seen(formal, undefined, 'user-anna').label, 'Serve una nuova proposta')
  assert.equal(seen(root('blocked', 'needs_input'), undefined, null).label, 'Attende risposta')
  assert.equal(seen(root('blocked', 'needs_input', { attende: 'luca' }), undefined, null).label, 'Attende risposta da @luca')
  assert.equal(seen(root('blocked', 'edited'), undefined, null).label, 'Testo modificato')
  assert.deepEqual(seen(undefined, undefined, null), { label: 'Messaggio', decides: false })
})
