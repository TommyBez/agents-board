import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db } = await testWorkspace({ channels: ['design'] })
const mara = { userId: await createMember(db, 'mara'), handle: 'mara' }
const { admit, admittedTurn, authorizedTurn, giverAuth } = await import('./session.ts')
const { database } = await import('./db.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const app = 'vercel:project:prj_1:production'
const turn = {
  giver: mara,
  thread: '42',
  channel: 'design',
  dispatch: { id: '00000000-0000-4000-8000-000000000001', attempt: '2026-01-02 12:34:56.123456+00' },
  claimEpoch: 7,
}
const NOT_HANDED = 'This turn was not started by someone who can give work to Dev.'

test('the handoff preserves the person, the precise delivery attempt and any held claim', () => {
  for (const claimEpoch of [7, null]) {
    const input = { ...turn, claimEpoch }
    const caller = giverAuth(app, input)
    assert.equal(caller.principalId, `${app}+mara`)
    assert.deepEqual(authorizedTurn(caller), input)
  }
})

test('a turn is admitted for the person who asked, and denied as soon as the level excludes them', async () => {
  const caller = giverAuth(app, turn)
  const excluded = { ok: false, reason: 'The person who gave you this work can no longer give you work in this space.' }
  assert.deepEqual(await admit(caller), excluded)
  await setLevel(db, INTERNAL, 'dev', 'team')
  const admission = await admit(caller)
  assert.equal(admission.ok, true)
  assert.deepEqual(admission.giver, mara)
  await setLevel(db, INTERNAL, 'dev', 'disabled')
  assert.deepEqual(await admit(caller), excluded)
})

test('a turn stops at the next model request after the level goes down', async (t) => {
  const { default: hook } = await import('../hooks/cancel-turns-without-standing.ts')
  t.mock.method(console, 'warn', () => {})
  const cancelled = []
  const ctx = { session: { id: 'session', auth: { current: giverAuth(app, turn) } }, cancel: (reason) => cancelled.push(reason) }
  await setLevel(db, INTERNAL, 'dev', 'team')
  await hook.events['turn.started']({}, ctx)
  await hook.events['model.requested']({}, ctx)
  assert.deepEqual(cancelled, [])
  await setLevel(db, INTERNAL, 'dev', 'administrator')
  await hook.events['model.requested']({}, ctx)
  assert.deepEqual(cancelled, ['The person who gave you this work can no longer give you work in this space.'])
})

test('no tool runs once the person who asked can no longer give work', async () => {
  const { default: agent } = await import('../agent.ts')
  const decide = async (caller) => await agent.approval({ session: { auth: { current: caller } } })
  const caller = giverAuth(app, turn)
  await setLevel(db, INTERNAL, 'dev', 'team')
  assert.equal(await decide(caller), undefined)
  await setLevel(db, INTERNAL, 'dev', 'administrator')
  assert.deepEqual(await decide(caller), {
    type: 'denied',
    reason: 'The person who gave you this work can no longer give you work in this space.',
  })
  assert.deepEqual(await decide(null), { type: 'denied', reason: NOT_HANDED })
})

test('only a handoff of T-Board can start a turn', async () => {
  const caller = giverAuth(app, turn)
  assert.deepEqual(await admit(null), { ok: false, reason: NOT_HANDED })
  await Array.fromAsync(['board-watcher', 'local-dev', 'vercel-oidc'], async (authenticator) => {
    const foreign = { ...caller, authenticator }
    assert.equal(authorizedTurn(foreign), null)
    assert.throws(() => admittedTurn(foreign), { message: NOT_HANDED })
    assert.deepEqual(await admit(foreign), { ok: false, reason: NOT_HANDED })
  })
})

test('an incomplete handoff or invalid claim epoch cannot address a turn', () => {
  const caller = giverAuth(app, turn)
  const invalid = [{ userId: '' }, { handle: undefined }, { channel: '' }, { thread: ['42'] }, { dispatch: undefined }, { attempt: '' }]
  for (const claimEpoch of ['0', '-1', '1.5', 'not-an-epoch', ['7']]) {
    invalid.push({ claimEpoch })
  }
  for (const changed of invalid) {
    assert.equal(authorizedTurn({ ...caller, attributes: { ...caller.attributes, ...changed } }), null)
  }
})
