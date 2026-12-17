import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { SIGN_IN_CODE } from './credentials.ts'
import { testDatabase } from '../testing/database.mjs'
import { isolateProcess } from '../testing/environment.mjs'
import { captureMail, postAuth, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { createMember } from '../testing/workspace.mjs'

isolateProcess({ origin: 'https://board.example.test' })
const { db } = await testDatabase()
after(async () => (await import('../db/index.ts')).pool.end())

async function member(name, verified = true) {
  await createMember(db, name, { internal: false, onboarded: false, verified })
  return `${name}@example.test`
}

async function sessions(id) {
  return (await db.query('SELECT id FROM session WHERE "userId" = $1', [id])).rowCount
}

test('a missing mail service rejects requests uniformly without issuing codes', async () => {
  const known = await member('outage')
  for (const email of [known, 'unknown@example.test']) {
    const response = await requestCode(email)
    assert.equal(response.status, 503)
    assert.equal((await response.json()).code, 'EMAIL_UNAVAILABLE')
  }
  assert.equal((await db.query('SELECT id FROM verification')).rowCount, 0)
})

test('unknown addresses get the same response but no email or account, including when a server-issued code exists', async (t) => {
  const mail = await captureMail(t)
  const email = 'missing@example.test'
  const response = await requestCode(email)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { success: true })
  assert.equal((await db.query('SELECT id FROM verification')).rowCount, 0)
  const { auth } = await import('../auth.ts')
  const otp = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
  const denied = await signIn(email, otp)
  assert.equal(denied.status, 400)
  assert.equal((await denied.json()).code, 'INVITE_REQUIRED')
  assert.equal((await db.query('SELECT id FROM "user" WHERE email = $1', [email])).rowCount, 0)
  assert.equal(await mail.count(), 0)
})

test('old credentials, recovery, OTP preflight and alternate OTP purposes cannot be used', async (t) => {
  const mail = await captureMail(t)
  const email = await member('existing')
  const { auth } = await import('../auth.ts')
  const password = 'a-passphrase-for-this-test'
  const hash = await (await auth.$context).password.hash(password)
  await db.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('old', 'user-existing', 'credential', 'user-existing', $1)`,
    [hash],
  )
  for (const path of [
    'sign-in/email',
    'sign-up/email',
    'request-password-reset',
    'email-otp/request-password-reset',
    'email-otp/check-verification-otp',
    'email-otp/verify-email',
    'email-otp/change-email',
    'forget-password/email-otp',
  ]) {
    assert.equal((await postAuth(path, { email, name: 'Test', password, type: 'sign-in', otp: '123456' })).status, 404, path)
  }
  for (const type of ['email-verification', 'change-email', 'forget-password']) {
    assert.equal((await postAuth('email-otp/send-verification-otp', { email, type })).status, 400)
  }
  assert.equal(await mail.count(), 0)
  assert.equal(await sessions('user-existing'), 0)
  const code = await receiveCode(mail, email.toUpperCase())
  const verified = await signIn(email, code)
  assert.equal(verified.status, 200)
  assert.equal((await verified.json()).user.id, 'user-existing')
  assert.equal(await sessions('user-existing'), 1)
})

test('a suspended account loses sessions and cannot use an in-flight code or receive another until reactivated', async (t) => {
  const mail = await captureMail(t)
  const { changeMemberAccess } = await import('./suspension.ts')
  const email = await member('mara')
  assert.equal((await signIn(email, await receiveCode(mail, email))).status, 200)
  const inFlight = await receiveCode(mail, email)
  assert.deepEqual(await changeMemberAccess('user-mara', 'suspend'), { ok: true })
  assert.equal(await sessions('user-mara'), 0)
  const refused = await signIn(email, inFlight)
  assert.equal(refused.status, 403)
  assert.equal((await refused.json()).code, 'ACCOUNT_SUSPENDED')
  assert.deepEqual(await (await requestCode(email)).json(), { success: true })
  assert.equal(await sessions('user-mara'), 0)
  assert.equal(await mail.count(), 2)
  assert.deepEqual(await changeMemberAccess('user-mara', 'reactivate'), { ok: true })
  assert.equal((await signIn(email, await receiveCode(mail, email))).status, 200)
})

test('a code is never stored readable, rotates on resend, expires and stops after the allowed mistakes', async (t) => {
  const mail = await captureMail(t)
  const email = await member('limits')
  const first = await receiveCode(mail, email)
  const { rows: stored } = await db.query('SELECT * FROM verification')
  assert.ok(stored.length)
  assert.ok(!JSON.stringify(stored).includes(first))
  for (const { expiresAt } of stored) assert.ok(expiresAt.getTime() <= Date.now() + SIGN_IN_CODE.expiresInSeconds * 1000)
  const resent = [await receiveCode(mail, email), await receiveCode(mail, email)]
  assert.ok(resent.some((code) => code !== first))
  const latest = resent.at(-1)
  if (latest !== first) assert.equal((await signIn(email, first)).status, 400)
  await db.query(`UPDATE verification SET "expiresAt" = NOW() - interval '1 minute'`)
  assert.equal((await signIn(email, latest)).status, 400)
  const code = await receiveCode(mail, email)
  const other = code === '000000' ? '000001' : '000000'
  for (let i = 0; i < SIGN_IN_CODE.attempts; i++) assert.equal((await signIn(email, other)).status, 400)
  const exhausted = await signIn(email, code)
  assert.equal((await exhausted.json()).code, 'TOO_MANY_ATTEMPTS')
  assert.equal(await sessions('user-limits'), 0)
})

test('only one concurrent redemption issues a session and first access verifies an existing unverified account', async (t) => {
  const email = await member('parallel', false)
  const code = await receiveCode(await captureMail(t), email)
  const calls = await Promise.all([signIn(email, code), signIn(email, code)])
  assert.deepEqual(calls.map((r) => r.status).sort(), [200, 400])
  assert.equal((await signIn(email, code)).status, 400)
  assert.equal(await sessions('user-parallel'), 1)
  assert.equal((await db.query(`SELECT "emailVerified" FROM "user" WHERE id = 'user-parallel'`)).rows[0].emailVerified, true)
})
