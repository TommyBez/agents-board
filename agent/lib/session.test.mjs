import assert from 'node:assert/strict'
import { test } from 'node:test'

import { adminAuth, authorizedTurn, isAdminCaller } from './session.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const turn = {
  thread: '42',
  channel: 'generale',
  dispatch: '00000000-0000-4000-8000-000000000001',
  attempt: '2026-01-02 12:34:56.123456+00',
  claimEpoch: 7,
}

test('the handoff preserves the precise delivery attempt and any held claim', () => {
  for (const claimEpoch of [7, null]) {
    const input = { ...turn, claimEpoch }
    const caller = adminAuth(facts, input)
    assert.equal(caller.principalId, `${app}+tommaso`)
    assert.equal(isAdminCaller(caller, facts), true)
    assert.deepEqual(authorizedTurn(caller), input)
  }
})

test('only the current administrator can act through a T-Board handoff', () => {
  const caller = adminAuth(facts, turn)
  for (const changed of [{ adminUserId: 'u_mara' }, { adminHandle: 'mara' }, { appPrincipal: preview }]) {
    assert.equal(isAdminCaller(caller, { ...facts, ...changed }), false)
  }
  assert.equal(isAdminCaller(caller, null), false)
  for (const changed of [{ handle: 'mara' }, { userId: 'u_mara' }]) {
    assert.equal(isAdminCaller({ ...caller, attributes: { ...caller.attributes, ...changed } }, facts), false)
  }
  assert.equal(isAdminCaller({ ...caller, principalId: `${preview}+tommaso` }, facts), false)
  assert.equal(isAdminCaller(null, facts), false)
  for (const authenticator of ['board-watcher', 'local-dev', 'vercel-oidc']) {
    const foreign = { ...caller, authenticator }
    assert.equal(isAdminCaller(foreign, facts), false)
    assert.equal(authorizedTurn(foreign), null)
  }
})

test('an incomplete handoff or invalid claim epoch cannot address a turn', () => {
  const caller = adminAuth(facts, turn)
  const invalid = [{ channel: '' }, { thread: ['42'] }, { dispatch: undefined }, { attempt: '' }]
  for (const claimEpoch of ['0', '-1', '1.5', 'not-an-epoch', ['7']]) {
    invalid.push({ claimEpoch })
  }
  for (const changed of invalid) {
    assert.equal(authorizedTurn({ ...caller, attributes: { ...caller.attributes, ...changed } }), null)
  }
})
