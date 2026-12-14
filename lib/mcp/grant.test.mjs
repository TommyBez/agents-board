import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db, team, skip } = await testWorkspace()

test('a live grant intersects the token scopes and rejects old tokens and wrong audiences', { skip }, async () => {
  const { checkGrant } = await import('./grant.ts')
  const userId = await createMember(db, 'alice')
  const token = await grantAccess(db, userId, 'reviewer')
  const readOnly = await checkGrant({ ...token, scopes: ['board:read', 'email'] })
  assert.equal(readOnly.ok, true)
  assert.equal(readOnly.clientName, 'reviewer')
  assert.deepEqual(readOnly.scopes, ['board:read'])
  assert.equal(readOnly.member.handle, 'alice')
  assert.equal('email' in readOnly.member, false)
  assert.equal((await checkGrant({ ...token, issuedAt: 0 })).ok, false)
  assert.equal((await checkGrant({ ...token, scopes: ['board:write'] })).ok, false)
  await db.query(`UPDATE "oauthConsent" SET resources = '["https://other.example.test/api/mcp"]' WHERE "userId" = $1`, [userId])
  assert.equal((await checkGrant(token)).ok, false)
  await db.query(`UPDATE "oauthConsent" SET resources = '["http://localhost:3000/api/mcp/"]', scopes = '["board:read"]' WHERE "userId" = $1`, [userId])
  assert.deepEqual((await checkGrant(token)).scopes, ['board:read'])
  await db.query('UPDATE "user" SET "suspendedAt" = now() WHERE id = $1', [userId])
  assert.equal((await checkGrant(token)).ok, false)
  await db.query('UPDATE "user" SET "suspendedAt" = null WHERE id = $1', [userId])
  assert.equal((await checkGrant(token)).ok, true)
  await db.query('UPDATE "oauthClient" SET disabled = true WHERE "clientId" = $1', [token.clientId])
  assert.equal((await checkGrant(token)).ok, false)
})

test('concurrent clients cannot share an active identity and disconnected authors retain attribution', { skip }, async () => {
  const { upsertAgentIdentity } = await import('./identity.ts')
  const { listExternalAgentIdentities } = await import('../external-agents.ts')
  const { revokeAgentAccess } = await import('./revocation.ts')
  const { authorOf } = await import('../board/actors.ts')
  const { listMentionable } = await import('../people.ts')
  const userId = await createMember(db, 'bea')
  const viewer = { userId, isAdmin: false }
  const clients = ['client-a', 'client-b']
  for (const id of clients) await grantAccess(db, userId, id)
  const claim = (clientId) => upsertAgentIdentity({ userId, userHandle: 'bea', agentName: 'Revisión', clientId })
  const results = await Promise.allSettled(clients.map(claim))
  const winner = results.findIndex((entry) => entry.status === 'fulfilled')
  assert.notEqual(winner, -1)
  assert.equal(results[1 - winner].status, 'rejected')
  assert.match(results[1 - winner].reason.message, /another connection/)
  const { profile } = await claim(clients[winner])
  assert.equal(profile, 'revision--bea')
  assert.equal((await listMentionable(viewer)).agents.some((item) => item.handle === profile), true)

  await revokeAgentAccess({ userId, clientId: clients[winner] })
  assert.equal((await listMentionable(viewer)).agents.some((item) => item.handle === profile), false)
  assert.deepEqual(authorOf(profile, await listExternalAgentIdentities()), { handle: profile, name: 'revision', via: 'bea', kind: 'external-agent' })
  assert.equal((await claim(clients[1 - winner])).profile, profile)
  assert.equal((await listMentionable(viewer)).agents.some((item) => item.handle === profile), true)
})

test('a new connection cannot inherit sends left behind by an interrupted revocation', { skip }, async () => {
  const { upsertAgentIdentity } = await import('./identity.ts')
  const userId = await createMember(db, 'nico')
  await grantAccess(db, userId, 'before')
  await grantAccess(db, userId, 'after')
  const claim = (clientId) => upsertAgentIdentity({ userId, userHandle: 'nico', agentName: 'helper', clientId })
  const { profile } = await claim('before')
  const schedule = await team.as(profile).schedule('agenda', { in: '1d', text: 'Old reminder' })
  await db.query('DELETE FROM "oauthConsent" WHERE "clientId" = $1', ['before'])
  assert.equal((await claim('after')).profile, profile)
  assert.equal((await team.schedules({})).some((row) => row.id === schedule.id), false)
})

test('narrowing a consent deletes older refresh tokens instead of revoking them, so Better Auth never revokes the whole family', { skip }, async () => {
  const userId = await createMember(db, 'refresher')
  await grantAccess(db, userId, 'refreshing-app')
  const insert = (id, createdAt) =>
    db.query(
      `INSERT INTO "oauthRefreshToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
         VALUES ($1, $1, 'refreshing-app', $2, now() + interval '1 day', $3, '["board:read","board:write"]')`,
      [id, userId, createdAt],
    )
  await insert('before-change', new Date(Date.now() - 60_000))
  await db.query(`UPDATE "oauthConsent" SET scopes = '["board:read"]', "updatedAt" = now() WHERE "userId" = $1`, [userId])
  await insert('after-change', new Date(Date.now() + 60_000))
  const { rows } = await db.query(`SELECT id FROM "oauthRefreshToken" WHERE "userId" = $1 ORDER BY id`, [userId])
  assert.deepEqual(rows.map((row) => row.id), ['after-change'])
})
