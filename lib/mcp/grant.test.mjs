import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/model.ts'
import {
  createMember,
  grantAccess,
  issueRefreshToken,
  reinstate,
  renewConsent,
  setClientDisabled,
  setConsentResource,
  setConsentScopes,
  suspend,
  testWorkspace,
  withdrawConsent,
} from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('a live grant intersects the token scopes and rejects old tokens and wrong audiences', async () => {
  const { checkGrant } = await import('./grant.ts')
  const userId = await createMember(db, 'alice')
  const token = await grantAccess(db, userId, 'reviewer', INTERNAL)
  const readOnly = await checkGrant({ ...token, scopes: ['board:read', 'email'] })
  assert.equal(readOnly.ok, true)
  assert.equal(readOnly.clientName, 'reviewer')
  assert.deepEqual(readOnly.scopes, ['board:read'])
  assert.equal(readOnly.member.handle, 'alice')
  assert.equal('email' in readOnly.member, false)
  const { ok: stale } = await checkGrant({ ...token, issuedAt: 0 })
  assert.equal(stale, false)
  const { ok: writeOnly } = await checkGrant({ ...token, scopes: ['board:write'] })
  assert.equal(writeOnly, false)
  await setConsentResource(db, userId, 'https://other.example.test/api/mcp')
  const { ok: foreign } = await checkGrant(token)
  assert.equal(foreign, false)
  await setConsentResource(db, userId, 'http://localhost:3000/api/mcp/')
  await setConsentScopes(db, userId, ['board:read'])
  const { scopes } = await checkGrant(token)
  assert.deepEqual(scopes, ['board:read'])
  await suspend(db, userId)
  const { ok: suspended } = await checkGrant(token)
  assert.equal(suspended, false)
  await reinstate(db, userId)
  const { ok: reinstated } = await checkGrant(token)
  assert.equal(reinstated, true)
  await setClientDisabled(db, token.clientId, true)
  const { ok: disabled } = await checkGrant(token)
  assert.equal(disabled, false)
})

test('concurrent clients cannot share an active identity and disconnected authors retain attribution', async () => {
  const { upsertAgentIdentity } = await import('./identity.ts')
  const { externalIdentities } = await import('../recipients.ts')
  const { revokeAgentAccess } = await import('../connections/revoke.ts')
  const { authorOf } = await import('../board/actors.ts')
  const { listMentionable } = await import('../people.ts')
  const userId = await createMember(db, 'bea')
  const viewer = { userId, isAdmin: false }
  const clients = ['client-a', 'client-b']
  await Array.fromAsync(clients, async (id) => {
    await grantAccess(db, userId, id, INTERNAL)
  })
  const claim = async (clientId) =>
    await upsertAgentIdentity({ organizationId: INTERNAL, member: { handle: 'bea' }, token: { userId, clientId } }, 'Revisión')
  const results = await Promise.allSettled(clients.map(claim))
  const winner = results.findIndex((entry) => entry.status === 'fulfilled')
  assert.notEqual(winner, -1)
  assert.equal(results[1 - winner].status, 'rejected')
  assert.match(results[1 - winner].reason.message, /another connection/u)
  const { profile } = await claim(clients[winner])
  assert.equal(profile, 'revision--bea')
  const { agents: connected } = await listMentionable(viewer)
  assert.equal(
    connected.some((item) => item.handle === profile),
    true
  )

  await revokeAgentAccess({ userId, clientId: clients[winner] })
  const { agents: afterRevocation } = await listMentionable(viewer)
  assert.equal(
    afterRevocation.some((item) => item.handle === profile),
    false
  )
  assert.deepEqual(authorOf(profile, await externalIdentities(db, INTERNAL)), {
    handle: profile,
    name: 'revision',
    via: 'bea',
    kind: 'external-agent',
  })
  const { profile: reclaimed } = await claim(clients[1 - winner])
  assert.equal(reclaimed, profile)
  const { agents: reconnected } = await listMentionable(viewer)
  assert.equal(
    reconnected.some((item) => item.handle === profile),
    true
  )
})

test('a new connection cannot inherit sends left behind by an interrupted revocation', async () => {
  const { upsertAgentIdentity } = await import('./identity.ts')
  const userId = await createMember(db, 'nico')
  await grantAccess(db, userId, 'before', INTERNAL)
  await grantAccess(db, userId, 'after', INTERNAL)
  const claim = async (clientId) =>
    await upsertAgentIdentity({ organizationId: INTERNAL, member: { handle: 'nico' }, token: { userId, clientId } }, 'helper')
  const { profile } = await claim('before')
  const schedule = await team.as(profile).schedule('agenda', { in: '1d', text: 'Old reminder' })
  await withdrawConsent(db, userId, 'before')
  const { profile: inherited } = await claim('after')
  assert.equal(inherited, profile)
  const schedules = await team.schedules({})
  assert.equal(
    schedules.some((row) => row.id === schedule.id),
    false
  )
})

test('narrowing a consent deletes older refresh tokens instead of revoking them, so Better Auth never revokes the whole family', async () => {
  const userId = await createMember(db, 'refresher')
  await grantAccess(db, userId, 'refreshing-app', INTERNAL)
  const issue = async (id, createdAt) => {
    await issueRefreshToken(db, { id, userId, clientId: 'refreshing-app', createdAt })
  }
  await issue('before-change', new Date(Date.now() - 60_000))
  await renewConsent(db, userId, ['board:read'])
  await issue('after-change', new Date(Date.now() + 60_000))
  const { rows } = await db.$client.query(`SELECT id FROM "oauthRefreshToken" WHERE "userId" = $1 ORDER BY id`, [userId])
  assert.deepEqual(
    rows.map((row) => row.id),
    ['after-change']
  )
})
