import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { setTimeout as timeout } from 'node:timers/promises'
import { testDatabase } from '../testing/database.mjs'
import { mailbox } from '../testing/resend.mjs'
import { captureMail, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'

process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
process.env.NODE_ENV = 'test'
process.env.VERCEL_ENV = 'test'
process.env.ADMIN_EMAIL = 'admin@example.test'
process.env.BETTER_AUTH_URL = 'https://board.example.test'

const { db, skip } = await testDatabase()
let appPool

before(async () => {
  if (!skip) await db.query(`insert into "user" (id, name, email) values ('inviter', 'Pat', 'pat@example.test')`)
})
after(() => appPool?.end())

async function setup(t) {
  const mail = await captureMail(t)
  appPool ??= (await import('../db/index.ts')).pool
  const invites = await import('../invites.ts')
  const admin = await import('../../app/admin/data.ts')
  return { invites, admin, mail }
}

async function deliveredToken(mail, email) {
  const token = (await mail.receive(email)).text.match(/\/sign-up\?invite=([^\s]+)/)?.[1]
  assert.ok(token, 'The last email should contain a signup link')
  return token
}

test('only the invited email can claim a link, a failed signup releases it and a committed signup consumes it', { skip }, async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'ada@example.test'
  assert.equal((await invites.inviteByEmail('  Ada@Example.test ', 'inviter')).ok, true)
  const token = await deliveredToken(mail, email)
  assert.equal(await invites.isUsableInviteFor(token, 'ADA@EXAMPLE.TEST'), true)
  assert.equal(await invites.claimInvite(token, 'other@example.test'), false)

  const claims = await Promise.all([invites.claimInvite(token, email), invites.claimInvite(token, email)])
  assert.deepEqual(claims.sort(), [false, true])
  assert.equal(await invites.findUsableInvite(token), null)
  await invites.releaseInviteClaim(token)
  assert.equal(await invites.claimInvite(token, email), true)

  await db.query(`insert into "user" (id, name, email) values ('ada', 'Ada', $1)`, [email])
  await invites.consumeInvite(token, 'ada')
  await invites.releaseInviteClaim(token)
  assert.equal(await invites.claimInvite(token, email), false)
  assert.equal((await invites.inviteByEmail(email, 'inviter')).ok, false)
  assert.equal(await mail.count(), 1)
})

test('approval survives a delivery failure, with one unsent invite that can be replaced and revoked', { skip }, async (t) => {
  const { invites, admin, mail } = await setup(t)
  const request = { email: 'lin@example.test', name: 'Lin', note: '' }
  assert.deepEqual(await invites.requestInvite(request), { ok: true })
  assert.deepEqual(await invites.requestInvite({ ...request, email: 'LIN@example.test' }), { ok: true })
  assert.deepEqual(await invites.requestInvite({ ...request, email: 'pat@example.test' }), { ok: true })
  assert.equal(await mail.count(), 1)
  const pending = (await admin.pendingRequests()).filter((row) => row.email === request.email || row.email === 'pat@example.test')
  assert.deepEqual(pending.map((row) => row.email), [request.email])
  const requestId = pending[0].id
  const invitesFor = async () => (await admin.listInvites()).filter((row) => row.email === request.email)

  t.mock.method(console, 'error', () => {})
  const rejected = await mailbox(t, { allowlist: [] })
  Object.assign(process.env, rejected.env)
  try {
    const result = await invites.approveRequest(requestId, 'inviter')
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'not_sent')
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.equal(await rejected.count(), 0)
  assert.equal(await mail.count(), 1)
  assert.equal((await invites.approveRequest(requestId, 'inviter')).ok, false)
  assert.equal((await admin.pendingRequests()).some((row) => row.id === requestId), false)
  const [unsent] = await invitesFor()
  assert.equal((await invitesFor()).length, 1)
  assert.equal(unsent.status, 'pending')
  assert.equal(unsent.sentAt, null)

  assert.equal((await invites.resendInvite(unsent.id, 'inviter')).ok, true)
  const token = await deliveredToken(mail, request.email)
  assert.equal(await invites.isUsableInviteFor(token, request.email), true)
  const sent = (await invitesFor()).filter((row) => row.status === 'pending')
  assert.equal(sent.length, 1)
  assert.notEqual(sent[0].id, unsent.id)
  assert.ok(sent[0].sentAt)
  assert.equal((await invitesFor()).find((row) => row.id === unsent.id).status, 'revoked')
  assert.equal(await invites.revokeInvite(sent[0].id), true)
  assert.equal(await invites.claimInvite(token, request.email), false)
  assert.equal((await invitesFor()).find((row) => row.id === sent[0].id).status, 'revoked')
})

test('admin access serializes concurrent requests, honors the cooldown and stops once the account exists', { skip }, async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'admin@example.test'
  const endCooldown = () => db.query(`update invite set "createdAt" = timestamp '2000-01-01' where email = $1`, [email])
  await Promise.all([invites.requestAdminAccess(), invites.requestAdminAccess()])
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 1)
  const first = await deliveredToken(mail, email)
  assert.equal(await invites.isUsableInviteFor(first, email), true)

  await endCooldown()
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 2)
  assert.equal(await invites.findUsableInvite(first), null)
  const latest = await deliveredToken(mail, email)
  assert.equal(await invites.isUsableInviteFor(latest, email), true)

  await db.query(`update invite set "expiresAt" = timestamp '2000-01-01' where email = $1`, [email])
  assert.equal(await invites.claimInvite(latest, email), false)
  await endCooldown()
  await db.query(`insert into "user" (id, name, email) values ('admin', 'Admin', $1)`, [email])
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 2)
})

test('only the invited address can request a code and a revoked invitation cannot create an account', { skip }, async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'revoked@example.test'
  await invites.inviteByEmail(email, 'inviter')
  const token = await deliveredToken(mail, email)
  assert.equal((await requestCode('someone-else@example.test', token)).status, 400)
  const code = await receiveCode(mail, email, token)
  assert.equal(await invites.isUsableInviteFor(token, email), true)
  const [{ id }] = (await db.query('SELECT id FROM invite WHERE email = $1', [email])).rows
  await invites.revokeInvite(id)
  assert.equal((await signIn(email, code, token)).status, 400)
  assert.equal((await signIn(email, code)).status, 400)
  assert.equal((await db.query('SELECT id FROM "user" WHERE email = $1', [email])).rowCount, 0)
  assert.equal(await mail.count(), 2)
})

test('a failed account insert leaves the original link usable until a signup commits', { skip }, async (t) => {
  const { invites, admin, mail } = await setup(t)
  const email = 'retry@example.test'
  await invites.inviteByEmail(email, 'inviter')
  const token = await deliveredToken(mail, email)
  await db.query(`ALTER TABLE "user" ADD CONSTRAINT refuse_signup CHECK (email <> 'retry@example.test')`)
  try {
    t.mock.method(console, 'error', () => {})
    const failure = await signIn(email, await receiveCode(mail, email, token), token)
    assert.equal(failure.status, 500)
    assert.equal(await invites.isUsableInviteFor(token, email), true)
  } finally {
    await db.query('ALTER TABLE "user" DROP CONSTRAINT refuse_signup')
  }
  const code = await receiveCode(mail, email, token)
  const created = await signIn(email, code, token)
  assert.equal(created.status, 200, await created.text())
  assert.ok(created.headers.get('set-cookie'))
  assert.deepEqual((await db.query('SELECT "emailVerified" FROM "user" WHERE email = $1', [email])).rows, [{ emailVerified: true }])
  assert.deepEqual((await admin.listInvites()).filter((row) => row.email === email).map((row) => row.status), ['used'])
  assert.equal((await signIn(email, code, token)).status, 400)
})

test('a losing signup cannot release the invitation while the winning insert is still in flight', { skip }, async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'parallel@example.test'
  await invites.inviteByEmail(email, 'inviter')
  const token = await deliveredToken(mail, email)

  const code = await receiveCode(mail, email, token)
  const insert = await db.connect()
  const signups = []
  try {
    await insert.query('BEGIN; LOCK TABLE "user" IN SHARE MODE')
    signups.push(signIn(email, code, token))
    const deadline = Date.now() + 10_000
    for (;;) {
      const { rows } = await db.query(`SELECT pid FROM pg_locks WHERE relation = '"user"'::regclass AND NOT granted`)
      if (rows.length) break
      assert.ok(Date.now() < deadline, 'The first signup should attempt an insert')
      await timeout(10)
    }
    signups.push(signIn(email, code, token))
    const loser = await Promise.race([...signups, timeout(10_000, null, { ref: false })])
    assert.ok(loser, 'One signup should be rejected before the winning insert commits')
    assert.equal(loser.status, 400)
    assert.equal(await invites.isUsableInviteFor(token, email), false)
  } finally {
    await insert.query('ROLLBACK')
    insert.release()
  }
  assert.deepEqual((await Promise.all(signups)).map((r) => r.status).sort(), [200, 400])
  assert.equal(await invites.isUsableInviteFor(token, email), false)
})
