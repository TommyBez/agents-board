import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as timeout } from 'node:timers/promises'

import { applyMigration, testDatabase } from '../testing/database.mjs'
import { isolateProcess } from '../testing/environment.mjs'
import { mailbox } from '../testing/resend.mjs'
import { captureMail, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { ageInviteRequests, endInviteCooldown, expireInvite } from '../testing/time.mjs'
import { createMember, withdrawManagers } from '../testing/workspace.mjs'

isolateProcess({ origin: 'https://board.example.test' })
const { db } = await testDatabase()
let appPool

before(async () => await createMember(db, 'pat'))
after(() => appPool?.end())

const setup = async (t) => {
  const mail = await captureMail(t)
  if (!appPool) {
    const { pool } = await import('../db/index.ts')
    appPool = pool
  }
  const invites = {
    ...(await import('./workspace-invitations.ts')),
    ...(await import('./invite-requests.ts')),
    ...(await import('./invitations.ts')),
  }
  const admin = await import('../admin.ts')
  return { invites, admin, mail }
}

const deliveredToken = async (mail, email) => {
  const { text } = await mail.receive(email)
  const token = text.match(/\/sign-up\?invite=(?<token>[^\s]+)/u)?.groups.token
  assert.ok(token, 'The last email should contain a signup link')
  return token
}

test('only the invited email can accept a link, once, and accepting it opens Interno', async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'ada@example.test'
  const { ok: invited } = await invites.inviteByEmail('  Ada@Example.test ', 'user-pat')
  assert.equal(invited, true)
  const token = await deliveredToken(mail, email)
  assert.equal(await invites.isInvited(token, 'ADA@EXAMPLE.TEST'), true)
  const ada = { userId: await createMember(db, 'ada', { internal: false }), email }
  const spaces = async () => {
    const { rows } = await db.$client.query('SELECT "organizationId", role FROM member WHERE "userId" = $1', [ada.userId])
    return rows
  }
  assert.equal(await invites.acceptWorkspaceInvitation(token, { userId: 'user-pat', email: 'pat@example.test' }), false)
  assert.equal(await invites.isInvited(token, email), true)
  assert.deepEqual(await spaces(), [])

  const accepted = await Promise.all([invites.acceptWorkspaceInvitation(token, ada), invites.acceptWorkspaceInvitation(token, ada)])
  assert.deepEqual(
    accepted.toSorted((a, b) => Number(a) - Number(b)),
    [false, true]
  )
  assert.equal(await invites.findInvitation(token), null)
  assert.deepEqual(await spaces(), [{ organizationId: 'interno', role: 'member' }])
  const { ok: reinvited } = await invites.inviteByEmail(email, 'user-pat')
  assert.equal(reinvited, false)
  assert.equal(await mail.count(), 1)
})

test('approval survives a delivery failure, with one unsent invite that can be replaced and revoked', async (t) => {
  const { invites, admin, mail } = await setup(t)
  const request = { email: 'lin@example.test', name: 'Lin', note: '' }
  assert.deepEqual(await invites.requestInvite(request), { ok: true })
  assert.deepEqual(await invites.requestInvite({ ...request, email: 'LIN@example.test' }), { ok: true })
  assert.deepEqual(await invites.requestInvite({ ...request, email: 'pat@example.test' }), { ok: true })
  assert.equal(await mail.count(), 1)
  const requests = await admin.pendingRequests()
  const pending = requests.filter((row) => row.email === request.email || row.email === 'pat@example.test')
  assert.deepEqual(
    pending.map((row) => row.email),
    [request.email]
  )
  const requestId = pending[0].id
  const invitesFor = async () => {
    const listed = await admin.listInvites()
    return listed.filter((row) => row.email === request.email)
  }

  t.mock.method(console, 'error', () => {})
  const rejected = await mailbox(t, { allowlist: [] })
  Object.assign(process.env, rejected.env)
  try {
    const result = await invites.approveRequest(requestId, 'user-pat')
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'not_sent')
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.equal(await rejected.count(), 0)
  assert.equal(await mail.count(), 1)
  const { ok: reapproved } = await invites.approveRequest(requestId, 'user-pat')
  assert.equal(reapproved, false)
  const remaining = await admin.pendingRequests()
  assert.equal(
    remaining.some((row) => row.id === requestId),
    false
  )
  const [unsent] = await invitesFor()
  const unsentInvites = await invitesFor()
  assert.equal(unsentInvites.length, 1)
  assert.equal(unsent.status, 'pending')
  assert.equal(unsent.sentAt, null)

  const { ok: resent } = await invites.resendInvite(unsent.id, 'user-pat')
  assert.equal(resent, true)
  const token = await deliveredToken(mail, request.email)
  assert.equal(await invites.isInvited(token, request.email), true)
  const afterResend = await invitesFor()
  const sent = afterResend.filter((row) => row.status === 'pending')
  assert.equal(sent.length, 1)
  assert.notEqual(sent[0].id, unsent.id)
  assert.ok(sent[0].sentAt)
  const replaced = await invitesFor()
  assert.equal(replaced.find((row) => row.id === unsent.id).status, 'revoked')
  assert.equal(await invites.revokeInvite(sent[0].id), true)
  assert.equal(await invites.isInvited(token, request.email), false)
  const revoked = await invitesFor()
  assert.equal(revoked.find((row) => row.id === sent[0].id).status, 'revoked')
})

test('admin access serializes concurrent requests, honors the cooldown and stops once the account exists', async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'admin@example.test'
  await Promise.all([invites.requestAdminAccess(), invites.requestAdminAccess()])
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 1)
  const first = await deliveredToken(mail, email)
  assert.equal(await invites.isInvited(first, email), true)

  await endInviteCooldown(db, email)
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 2)
  assert.equal(await invites.findInvitation(first), null)
  const latest = await deliveredToken(mail, email)
  assert.equal(await invites.isInvited(latest, email), true)

  await expireInvite(db, email)
  assert.equal(await invites.isInvited(latest, email), false)
  await endInviteCooldown(db, email)
  await invites.requestAdminAccess()
  const valid = await deliveredToken(mail, email)
  const userId = await createMember(db, 'admin', { internal: false })
  assert.equal(await invites.acceptWorkspaceInvitation(valid, { userId, email }), true)
  await endInviteCooldown(db, email)
  await invites.requestAdminAccess()
  assert.equal(await mail.count(), 3)
})

test('the administrator manages Interno from the first access, and the migration finds the one who came before', async () => {
  const managers = async () => {
    const { rows } = await db.$client.query(`SELECT "userId" FROM member WHERE "organizationId" = 'interno' AND role = 'owner'`)
    return rows.map(({ userId }) => userId)
  }
  assert.deepEqual(await managers(), ['user-admin'])
  await withdrawManagers(db, 'interno')
  assert.deepEqual(await managers(), [])
  await applyMigration(db, '0011_interno_manager')
  assert.deepEqual(await managers(), ['user-admin'])
  const { rows } = await db.$client.query(`SELECT purpose FROM organization WHERE id = 'interno'`)
  assert.deepEqual(rows, [{ purpose: 'Il lavoro quotidiano del team' }])
})

test('only the invited address can request a code and a revoked invitation cannot create an account', async (t) => {
  const { invites, admin, mail } = await setup(t)
  const email = 'revoked@example.test'
  await invites.inviteByEmail(email, 'user-pat')
  const token = await deliveredToken(mail, email)
  const { status: uninvited } = await requestCode('someone-else@example.test', token)
  assert.equal(uninvited, 400)
  const code = await receiveCode(mail, email, token)
  assert.equal(await invites.isInvited(token, email), true)
  const listed = await admin.listInvites()
  const { id } = listed.find((row) => row.email === email)
  assert.equal(await invites.revokeInvite(id), true)
  const { status: withInvitation } = await signIn(email, code, token)
  assert.equal(withInvitation, 400)
  const { status: withoutInvitation } = await signIn(email, code)
  assert.equal(withoutInvitation, 400)
  const { rowCount: accounts } = await db.$client.query('SELECT id FROM "user" WHERE email = $1', [email])
  assert.equal(accounts, 0)
  assert.equal(await mail.count(), 2)
})

test('a failed account insert leaves the original link usable until a signup commits', async (t) => {
  const { invites, admin, mail } = await setup(t)
  const email = 'retry@example.test'
  await invites.inviteByEmail(email, 'user-pat')
  const token = await deliveredToken(mail, email)
  await db.$client.query(`ALTER TABLE "user" ADD CONSTRAINT refuse_signup CHECK (email <> 'retry@example.test')`)
  try {
    t.mock.method(console, 'error', () => {})
    const failure = await signIn(email, await receiveCode(mail, email, token), token)
    assert.equal(failure.status, 500)
    assert.equal(await invites.isInvited(token, email), true)
  } finally {
    await db.$client.query('ALTER TABLE "user" DROP CONSTRAINT refuse_signup')
  }
  const code = await receiveCode(mail, email, token)
  const created = await signIn(email, code, token)
  assert.equal(created.status, 200, await created.text())
  assert.ok(created.headers.get('set-cookie'))
  const { rows: users } = await db.$client.query('SELECT "emailVerified" FROM "user" WHERE email = $1', [email])
  assert.deepEqual(users, [{ emailVerified: true }])
  const listed = await admin.listInvites()
  assert.deepEqual(
    listed.filter((row) => row.email === email).map((row) => row.status),
    ['used']
  )
  const { status: reused } = await signIn(email, code, token)
  assert.equal(reused, 400)
})

test('an acceptance that fails after the account was created is completed at the next sign-in', async (t) => {
  const { invites, admin, mail } = await setup(t)
  const email = 'resume@example.test'
  await invites.inviteByEmail(email, 'user-pat')
  const token = await deliveredToken(mail, email)
  const account = async () => {
    const { rows } = await db.$client.query(
      `SELECT u.id, m."organizationId" AS space, (SELECT count(*)::int FROM session s WHERE s."userId" = u.id) AS sessions
          FROM "user" u LEFT JOIN member m ON m."userId" = u.id WHERE u.email = $1`,
      [email]
    )
    return rows
  }
  await db.$client.query(`ALTER TABLE member ADD CONSTRAINT refuse_member CHECK ("organizationId" <> 'interno') NOT VALID`)
  try {
    t.mock.method(console, 'error', () => {})
    const { status } = await signIn(email, await receiveCode(mail, email, token), token)
    assert.equal(status, 500)
  } finally {
    await db.$client.query('ALTER TABLE member DROP CONSTRAINT refuse_member')
  }
  const [created] = await account()
  assert.deepEqual(created, { id: created.id, space: null, sessions: 0 })
  assert.equal(await invites.isInvited(token, email), true)

  const resumed = await signIn(email, await receiveCode(mail, email, token), token)
  assert.equal(resumed.status, 200, await resumed.text())
  assert.deepEqual(await account(), [{ id: created.id, space: 'interno', sessions: 1 }])
  const listed = await admin.listInvites()
  assert.deepEqual(
    listed.filter((row) => row.email === email).map((row) => row.status),
    ['used']
  )
})

const blockedInsert = async (deadline) => {
  const { rows } = await db.$client.query(`SELECT pid FROM pg_locks WHERE relation = '"user"'::regclass AND NOT granted`)
  if (rows.length) {
    return
  }
  assert.ok(Date.now() < deadline, 'The first signup should attempt an insert')
  await timeout(10)
  await blockedInsert(deadline)
}

test('only one of two parallel signups succeeds and the invitation is used once', async (t) => {
  const { invites, mail } = await setup(t)
  const email = 'parallel@example.test'
  await invites.inviteByEmail(email, 'user-pat')
  const token = await deliveredToken(mail, email)

  const code = await receiveCode(mail, email, token)
  const insert = await db.$client.connect()
  const signups = []
  try {
    await insert.query('BEGIN; LOCK TABLE "user" IN SHARE MODE')
    signups.push(signIn(email, code, token))
    await blockedInsert(Date.now() + 10_000)
    signups.push(signIn(email, code, token))
    const loser = await Promise.race([...signups, timeout(10_000, null, { ref: false })])
    assert.ok(loser, 'One signup should be rejected before the winning insert commits')
    assert.equal(loser.status, 400)
  } finally {
    await insert.query('ROLLBACK')
    insert.release()
  }
  const responses = await Promise.all(signups)
  assert.deepEqual(
    responses.map((r) => r.status).toSorted((a, b) => a - b),
    [200, 400]
  )
  assert.equal(await invites.isInvited(token, email), false)
})

test('a flood of invite requests is refused until the hour has passed', async (t) => {
  const { invites } = await setup(t)
  const ask = async (index) => await invites.requestInvite({ email: `flood-${index}@example.test`, name: '', note: '' })
  const askUntilRefused = async (accepted) => {
    if (accepted === 200) {
      return accepted
    }
    const { ok } = await ask(accepted)
    return ok ? askUntilRefused(accepted + 1) : accepted
  }
  const accepted = await askUntilRefused(0)
  assert.ok(accepted > 0)
  assert.deepEqual(await ask('late'), { ok: false, reason: 'busy' })
  await ageInviteRequests(db)
  assert.deepEqual(await ask('late'), { ok: true })
})
