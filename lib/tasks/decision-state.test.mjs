import assert from 'node:assert/strict'
import { test } from 'node:test'

import { contactRecovery, decisionHistoryView, decisionNextStep, decisionOutcome } from './decision-state.ts'

test('the history names what became of a decision, and a withdrawal counts more than an answer never delivered', () => {
  assert.equal(decisionOutcome({ choice: 'limit', status: 'resumed' }), 'Con limiti')
  assert.equal(decisionOutcome({ choice: 'accept', status: 'withdrawn' }), 'Ritirata')
  assert.equal(decisionOutcome({ choice: null, status: 'superseded' }), 'Superata')
  assert.equal(decisionOutcome({ choice: null, status: 'waiting' }), 'In attesa')
})

test('history view never duplicates the record shown on the active decision card', () => {
  const v2 = { id: 'd2', version: 2, status: 'waiting' }
  const v1 = { id: 'd1', version: 1, status: 'revision' }

  assert.deepEqual(decisionHistoryView([], true), { card: null, past: [], title: 'Storico decisioni' })
  assert.deepEqual(decisionHistoryView([v1], true), { card: v1, past: [], title: 'Versioni precedenti' })
  assert.deepEqual(decisionHistoryView([v2, v1], true), { card: v2, past: [v1], title: 'Versioni precedenti' })

  const answered = { id: 'd3', version: 1, status: 'answered' }
  assert.deepEqual(decisionHistoryView([answered], false), { card: answered, past: [], title: 'Versioni precedenti' })

  const resumed = { id: 'd4', version: 2, status: 'resumed' }
  assert.deepEqual(decisionHistoryView([resumed, v1], false), { card: null, past: [resumed, v1], title: 'Storico decisioni' })
})

test('contact recovery follows the viewer permissions for missing and outside contacts', () => {
  const missing = { side: 'client', contact: null, reads: false }
  const outside = { side: 'client', contact: { handle: 'anna' }, reads: false }
  const ready = { side: 'client', contact: { handle: 'anna' }, reads: true }

  assert.equal(contactRecovery(ready, { canAddToChannel: true, canManageAccess: true }), null)
  assert.deepEqual(contactRecovery(missing, { canAddToChannel: false, canManageAccess: true }), {
    side: 'client',
    kind: 'appoint-in-access',
  })
  assert.deepEqual(contactRecovery(missing, { canAddToChannel: true, canManageAccess: false }), {
    side: 'client',
    kind: 'ask-manager-to-appoint',
  })
  assert.deepEqual(contactRecovery(outside, { canAddToChannel: true, canManageAccess: false }), {
    side: 'client',
    handle: 'anna',
    kind: 'add-to-channel',
  })
  assert.deepEqual(contactRecovery(outside, { canAddToChannel: false, canManageAccess: false }), {
    side: 'client',
    handle: 'anna',
    kind: 'ask-team-to-add',
  })
})

test('decision card picks the primary actionable next step for deciders, askers, managers and teammates', () => {
  const teamReady = { side: 'team', contact: { handle: 'giulia' }, reads: true }
  const clientReady = { side: 'client', contact: { handle: 'anna' }, reads: true }
  const clientMissing = { side: 'client', contact: null, reads: false }
  const clientOutside = { side: 'client', contact: { handle: 'anna' }, reads: false }

  assert.deepEqual(
    decisionNextStep({
      phase: 'waiting',
      recordSide: 'client',
      decides: true,
      canAsk: false,
      viewer: 'anna',
      sides: [teamReady, clientReady],
      permissions: { canAddToChannel: false, canManageAccess: false },
    }),
    { kind: 'answer' }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'answered',
      recordSide: 'client',
      decides: true,
      canAsk: false,
      viewer: 'anna',
      sides: [teamReady, clientReady],
      permissions: { canAddToChannel: false, canManageAccess: false },
    }),
    { kind: 'retry' }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'revision',
      recordSide: 'client',
      decides: false,
      canAsk: true,
      viewer: 'giulia',
      sides: [teamReady, clientReady],
      permissions: { canAddToChannel: false, canManageAccess: true },
    }),
    { kind: 'new-version', recovery: [] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'superseded',
      recordSide: 'client',
      decides: false,
      canAsk: true,
      viewer: 'giulia',
      sides: [teamReady, clientMissing],
      permissions: { canAddToChannel: false, canManageAccess: true },
    }),
    { kind: 'recover', recovery: [{ side: 'client', kind: 'appoint-in-access' }] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'superseded',
      recordSide: 'client',
      decides: false,
      canAsk: true,
      viewer: 'giulia',
      sides: [teamReady, clientOutside],
      permissions: { canAddToChannel: true, canManageAccess: true },
    }),
    { kind: 'recover', recovery: [{ side: 'client', handle: 'anna', kind: 'add-to-channel' }] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'superseded',
      recordSide: 'client',
      decides: false,
      canAsk: true,
      viewer: 'elisa',
      sides: [teamReady, clientOutside],
      permissions: { canAddToChannel: true, canManageAccess: false },
    }),
    { kind: 'new-version', recovery: [{ side: 'client', handle: 'anna', kind: 'add-to-channel' }] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'superseded',
      recordSide: 'client',
      decides: false,
      canAsk: false,
      viewer: 'giulia',
      sides: [teamReady, clientMissing],
      permissions: { canAddToChannel: false, canManageAccess: true },
    }),
    { kind: 'recover', recovery: [{ side: 'client', kind: 'appoint-in-access' }] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'superseded',
      recordSide: 'team',
      decides: false,
      canAsk: true,
      viewer: 'anna',
      sides: [{ side: 'team', contact: { handle: 'giulia' }, reads: false }, clientReady],
      permissions: { canAddToChannel: false, canManageAccess: false },
    }),
    { kind: 'recover', recovery: [{ side: 'team', handle: 'giulia', kind: 'ask-team-to-add' }] }
  )

  assert.deepEqual(
    decisionNextStep({
      phase: 'waiting',
      recordSide: 'team',
      decides: false,
      canAsk: true,
      viewer: 'elisa',
      sides: [teamReady],
      permissions: { canAddToChannel: false, canManageAccess: false },
    }),
    { kind: 'wait', canRevise: true }
  )
})
