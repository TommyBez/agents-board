import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminAuth, authorizedTurn, devTaskOf, isAdminAuthor, isAdminCaller, isDevAuthor, mayPublishFrom } from './identity.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const author = { principal: app, profile: 'tommaso' }
const turn = {
  thread: '42',
  channel: 'generale',
  dispatch: { id: '00000000-0000-4000-8000-000000000001', attempt: '2026-01-02 12:34:56.123456+00' },
  claimEpoch: 7,
}

test('Board authors must match the profile and deployment', () => {
  assert.equal(isAdminAuthor(author, facts), true)
  assert.equal(isAdminAuthor({ ...author, profile: 'mara' }, facts), false)
  assert.equal(isAdminAuthor({ ...author, profile: null }, facts), false)
  assert.equal(isAdminAuthor({ ...author, principal: preview }, facts), false)
  assert.equal(isAdminAuthor(author, { ...facts, adminHandle: null }), false)
  assert.equal(isDevAuthor({ principal: app, profile: 'dev' }, facts), true)
  assert.equal(isDevAuthor({ principal: preview, profile: 'dev' }, facts), false)
})

test('promoting another author’s message does not grant Dev permission to follow it', () => {
  const task = { owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const root = { by: author, task }
  assert.deepEqual(devTaskOf(root, facts), task)
  assert.equal(devTaskOf({ ...root, by: { principal: task.by, profile: null } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, owner: preview } }, facts), null)
  assert.equal(devTaskOf({ ...root, by: { ...author, profile: 'mara' } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, by: `${app}+mara` } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, for: `${preview}+dev` } }, facts), null)
})

test('the handoff preserves the precise delivery attempt and any held claim', () => {
  for (const claimEpoch of [7, null]) {
    const input = { ...turn, claimEpoch }
    const caller = adminAuth(facts, input)
    assert.equal(caller.principalId, `${app}+tommaso`)
    assert.equal(isAdminCaller(caller, facts), true)
    assert.deepEqual(authorizedTurn(caller), input)
  }
})

test('only the current administrator can act through a Bacheca handoff', () => {
  const caller = adminAuth(facts, turn)
  for (const changed of [{ adminUserId: 'u_mara' }, { adminHandle: 'mara' }, { adminUserId: null }, { appPrincipal: null }]) {
    assert.equal(isAdminCaller(caller, { ...facts, ...changed }), false)
  }
  for (const changed of [{ role: 'user' }, { handle: 'mara' }, { userId: 'u_mara' }]) {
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
  for (const claimEpoch of ['0', '-1', '1.5', 'not-an-epoch', ['7']]) invalid.push({ claimEpoch })
  for (const changed of invalid) {
    assert.equal(authorizedTurn({ ...caller, attributes: { ...caller.attributes, ...changed } }), null)
  }
})

test('publication needs a live claim by Dev on the authorized task, even after a new approval', () => {
  const now = Date.parse('2026-04-04T10:00:00Z')
  const task = { state: 'claimed', owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const check = (actor, expiry) => mayPublishFrom({ by: author, task: { ...task, claim: { actor, until: new Date(expiry).toISOString() } } }, facts, now)
  assert.equal(check(task.for, now + 60_000), true)
  assert.equal(check(task.for, now), false)
  assert.equal(check(`${app}+other`, now + 60_000), false)
  assert.equal(mayPublishFrom({ by: author, task: null }, facts), true)
  assert.equal(mayPublishFrom({ by: author, task: null, deleted: true }, facts), false)
})
