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

const { db, team, person } = await testWorkspace()
const { authorOf } = await import('../board/actors.ts')
const { listExternalAgentIdentities } = await import('../external-agents.ts')
const { listMentionable } = await import('../people.ts')
const { checkGrant } = await import('./grant.ts')
const { upsertAgentIdentity } = await import('./identity.ts')
const { revokeAgentAccess } = await import('./revocation.ts')

const isAccepted = async (token) => {
  const { ok } = await checkGrant(token)
  return ok
}

const claimProfile = async (userHandle, clientId) => {
  const agent = { organizationId: INTERNAL, userId: `user-${userHandle}`, userHandle, agentName: 'Revisión', clientId }
  const { profile } = await upsertAgentIdentity(agent)
  return profile
}

test('a live grant intersects the token scopes and rejects old tokens and wrong audiences', async () => {
  const userId = await createMember(db, 'alice')
  const token = await grantAccess(db, userId, 'reviewer', INTERNAL)
  const readOnly = await checkGrant({ ...token, scopes: ['board:read', 'email'] })
  assert.partialDeepStrictEqual(readOnly, { ok: true, clientName: 'reviewer', member: { handle: 'alice' } })
  assert.deepEqual(readOnly.scopes, ['board:read'])
  assert.equal('email' in readOnly.member, false)
  assert.equal(await isAccepted({ ...token, issuedAt: 0 }), false)
  assert.equal(await isAccepted({ ...token, scopes: ['board:write'] }), false)
  await setConsentResource(db, userId, 'https://other.example.test/api/mcp')
  assert.equal(await isAccepted(token), false)
  await setConsentResource(db, userId, 'http://localhost:3000/api/mcp/')
  await setConsentScopes(db, userId, ['board:read'])
  const { scopes } = await checkGrant(token)
  assert.deepEqual(scopes, ['board:read'])
  await suspend(db, userId)
  assert.equal(await isAccepted(token), false)
  await reinstate(db, userId)
  assert.equal(await isAccepted(token), true)
  await setClientDisabled(db, token.clientId, true)
  assert.equal(await isAccepted(token), false)
})

test('concurrent clients cannot share an active identity and disconnected authors retain attribution', async () => {
  const viewer = await person('bea')
  const { userId } = viewer
  const clients = ['client-a', 'client-b']
  await Array.fromAsync(clients, async (id) => {
    await grantAccess(db, userId, id, INTERNAL)
  })
  const results = await Promise.allSettled(clients.map(async (id) => await claimProfile('bea', id)))
  const winner = results.findIndex((entry) => entry.status === 'fulfilled')
  assert.notEqual(winner, -1)
  assert.equal(results[1 - winner].status, 'rejected')
  assert.match(results[1 - winner].reason.message, /another connection/u)
  const profile = await claimProfile('bea', clients[winner])
  assert.equal(profile, 'revision--bea')
  const isMentionable = async () => {
    const { agents } = await listMentionable(viewer)
    return agents.some(({ handle }) => handle === profile)
  }
  assert.equal(await isMentionable(), true)
  await revokeAgentAccess({ userId, clientId: clients[winner] })
  assert.equal(await isMentionable(), false)
  const author = authorOf(profile, await listExternalAgentIdentities(INTERNAL))
  assert.deepEqual(author, { handle: profile, name: 'revision', via: 'bea', kind: 'external-agent' })
  assert.equal(await claimProfile('bea', clients[1 - winner]), profile)
  assert.equal(await isMentionable(), true)
})

test('a new connection cannot inherit sends left behind by an interrupted revocation', async () => {
  const userId = await createMember(db, 'nico')
  await grantAccess(db, userId, 'before', INTERNAL)
  await grantAccess(db, userId, 'after', INTERNAL)
  const profile = await claimProfile('nico', 'before')
  await team.as(profile).schedule('agenda', { in: '1d', text: 'Old reminder' })
  await withdrawConsent(db, userId, 'before')
  assert.equal(await claimProfile('nico', 'after'), profile)
  assert.deepEqual(await team.schedules({}), [])
})

test('narrowing a consent deletes older refresh tokens instead of revoking them, so Better Auth never revokes the whole family', async () => {
  const userId = await createMember(db, 'refresher')
  await grantAccess(db, userId, 'refreshing-app', INTERNAL)
  await issueRefreshToken(db, 'before-change', userId, 'refreshing-app', new Date(Date.now() - 60_000))
  await renewConsent(db, userId, ['board:read'])
  await issueRefreshToken(db, 'after-change', userId, 'refreshing-app', new Date(Date.now() + 60_000))
  const { rows } = await db.$client.query(`SELECT id FROM "oauthRefreshToken" WHERE "userId" = $1`, [userId])
  assert.deepEqual(rows, [{ id: 'after-change' }])
})
