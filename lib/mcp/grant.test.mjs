import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, grantAccess, reinstate, setClientDisabled, suspend, testWorkspace, withdrawConsent } from '../testing/workspace.mjs'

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
  await db.query(`UPDATE "oauthConsent" SET resources = '["https://other.example.test/api/mcp"]' WHERE "userId" = $1`, [userId])
  const { ok: foreign } = await checkGrant(token)
  assert.equal(foreign, false)
  await db.query(
    `UPDATE "oauthConsent" SET resources = '["http://localhost:3000/api/mcp/"]', scopes = '["board:read"]' WHERE "userId" = $1`,
    [userId]
  )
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
  const { listExternalAgentIdentities } = await import('../external-agents.ts')
  const { revokeAgentAccess } = await import('./revocation.ts')
  const { authorOf } = await import('../board/actors.ts')
  const { listMentionable } = await import('../people.ts')
  const userId = await createMember(db, 'bea')
  const viewer = { userId, isAdmin: false }
  const clients = ['client-a', 'client-b']
  await Array.fromAsync(clients, async (id) => {
    await grantAccess(db, userId, id, INTERNAL)
  })
  const claim = async (clientId) =>
    await upsertAgentIdentity({ organizationId: INTERNAL, userId, userHandle: 'bea', agentName: 'Revisión', clientId })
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
  assert.deepEqual(authorOf(profile, await listExternalAgentIdentities(INTERNAL)), {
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
    await upsertAgentIdentity({ organizationId: INTERNAL, userId, userHandle: 'nico', agentName: 'helper', clientId })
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
  const insert = async (id, createdAt) =>
    await db.query(
      `INSERT INTO "oauthRefreshToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
         VALUES ($1, $1, 'refreshing-app', $2, now() + interval '1 day', $3, '["board:read","board:write"]')`,
      [id, userId, createdAt]
    )
  await insert('before-change', new Date(Date.now() - 60_000))
  await db.query(`UPDATE "oauthConsent" SET scopes = '["board:read"]', "updatedAt" = now() WHERE "userId" = $1`, [userId])
  await insert('after-change', new Date(Date.now() + 60_000))
  const { rows } = await db.query(`SELECT id FROM "oauthRefreshToken" WHERE "userId" = $1 ORDER BY id`, [userId])
  assert.deepEqual(
    rows.map((row) => row.id),
    ['after-change']
  )
})
