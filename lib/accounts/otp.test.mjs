import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { testDatabase } from '../testing/database.mjs'
import { isolateProcess } from '../testing/environment.mjs'
import { captureMail, postAuth, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { expireSignInCodes } from '../testing/time.mjs'
import { createMember } from '../testing/workspace.mjs'
import { SIGN_IN_CODE } from './credentials.ts'

isolateProcess({ origin: 'https://board.example.test' })
const { db } = await testDatabase()
after(async () => {
  const { pool } = await import('../db/index.ts')
  await pool.end()
})

const member = async (name, verified = true) => {
  await createMember(db, name, { internal: false, onboarded: false, verified })
  return `${name}@example.test`
}

const sessions = async (id) => {
  const { rowCount } = await db.$client.query('SELECT id FROM session WHERE "userId" = $1', [id])
  return rowCount
}

test('a missing mail service rejects requests uniformly without issuing codes', async () => {
  const known = await member('outage')
  await Array.fromAsync([known, 'unknown@example.test'], async (email) => {
    const response = await requestCode(email)
    assert.equal(response.status, 503)
    const { code } = await response.json()
    assert.equal(code, 'EMAIL_UNAVAILABLE')
  })
  const { rowCount: issued } = await db.$client.query('SELECT id FROM verification')
  assert.equal(issued, 0)
})

test('unknown addresses get the same response but no email or account, including when a server-issued code exists', async (t) => {
  const mail = await captureMail(t)
  const email = 'missing@example.test'
  const response = await requestCode(email)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { success: true })
  const { rowCount: issued } = await db.$client.query('SELECT id FROM verification')
  assert.equal(issued, 0)
  const { auth } = await import('../auth.ts')
  const otp = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
  const denied = await signIn(email, otp)
  assert.equal(denied.status, 400)
  const { code } = await denied.json()
  assert.equal(code, 'INVITE_REQUIRED')
  const { rowCount: accounts } = await db.$client.query('SELECT id FROM "user" WHERE email = $1', [email])
  assert.equal(accounts, 0)
  assert.equal(await mail.count(), 0)
})

test('passwords, recovery, OTP preflight and alternate OTP purposes cannot be used', async (t) => {
  const mail = await captureMail(t)
  const email = await member('existing')
  const password = 'a-passphrase-for-this-test'
  await Array.fromAsync(
    [
      'sign-in/email',
      'sign-up/email',
      'request-password-reset',
      'email-otp/request-password-reset',
      'email-otp/check-verification-otp',
      'email-otp/verify-email',
      'email-otp/change-email',
      'forget-password/email-otp',
    ],
    async (path) => {
      const { status } = await postAuth(path, { email, name: 'Test', password, type: 'sign-in', otp: '123456' })
      assert.equal(status, 404, path)
    }
  )
  await Array.fromAsync(['email-verification', 'change-email', 'forget-password'], async (type) => {
    const { status } = await postAuth('email-otp/send-verification-otp', { email, type })
    assert.equal(status, 400)
  })
  assert.equal(await mail.count(), 0)
  assert.equal(await sessions('user-existing'), 0)
  const code = await receiveCode(mail, email.toUpperCase())
  const verified = await signIn(email, code)
  assert.equal(verified.status, 200)
  const { user } = await verified.json()
  assert.equal(user.id, 'user-existing')
  assert.equal(await sessions('user-existing'), 1)
})

test('a suspended account loses sessions and cannot use an in-flight code or receive another until reactivated', async (t) => {
  const mail = await captureMail(t)
  const { changeMemberAccess } = await import('./suspension.ts')
  const email = await member('mara')
  const { status: beforeSuspension } = await signIn(email, await receiveCode(mail, email))
  assert.equal(beforeSuspension, 200)
  const inFlight = await receiveCode(mail, email)
  assert.deepEqual(await changeMemberAccess('user-mara', 'suspend'), { ok: true })
  assert.equal(await sessions('user-mara'), 0)
  const refused = await signIn(email, inFlight)
  assert.equal(refused.status, 403)
  const { code } = await refused.json()
  assert.equal(code, 'ACCOUNT_SUSPENDED')
  const silent = await requestCode(email)
  assert.deepEqual(await silent.json(), { success: true })
  assert.equal(await sessions('user-mara'), 0)
  assert.equal(await mail.count(), 2)
  assert.deepEqual(await changeMemberAccess('user-mara', 'reactivate'), { ok: true })
  const { status: afterReactivation } = await signIn(email, await receiveCode(mail, email))
  assert.equal(afterReactivation, 200)
})

test('a code is never stored readable, rotates on resend, expires and stops after the allowed mistakes', async (t) => {
  const mail = await captureMail(t)
  const email = await member('limits')
  const first = await receiveCode(mail, email)
  const { rows: stored } = await db.$client.query('SELECT * FROM verification')
  assert.ok(stored.length)
  assert.ok(!JSON.stringify(stored).includes(first))
  for (const { expiresAt } of stored) {
    assert.ok(expiresAt.getTime() <= Date.now() + SIGN_IN_CODE.expiresInSeconds * 1000)
  }
  const resent = [await receiveCode(mail, email), await receiveCode(mail, email)]
  assert.ok(resent.some((code) => code !== first))
  const latest = resent.at(-1)
  if (latest !== first) {
    const { status } = await signIn(email, first)
    assert.equal(status, 400)
  }
  await expireSignInCodes(db)
  const { status: expired } = await signIn(email, latest)
  assert.equal(expired, 400)
  const code = await receiveCode(mail, email)
  const other = code === '000000' ? '000001' : '000000'
  await Array.fromAsync({ length: SIGN_IN_CODE.attempts }, async () => {
    const { status } = await signIn(email, other)
    assert.equal(status, 400)
  })
  const exhausted = await signIn(email, code)
  const { code: refusal } = await exhausted.json()
  assert.equal(refusal, 'TOO_MANY_ATTEMPTS')
  assert.equal(await sessions('user-limits'), 0)
})

test('only one concurrent redemption issues a session and first access verifies an existing unverified account', async (t) => {
  const email = await member('parallel', false)
  const code = await receiveCode(await captureMail(t), email)
  const calls = await Promise.all([signIn(email, code), signIn(email, code)])
  assert.deepEqual(
    calls.map((r) => r.status).toSorted((a, b) => a - b),
    [200, 400]
  )
  const { status: reused } = await signIn(email, code)
  assert.equal(reused, 400)
  assert.equal(await sessions('user-parallel'), 1)
  const {
    rows: [user],
  } = await db.$client.query(`SELECT "emailVerified" FROM "user" WHERE id = 'user-parallel'`)
  assert.equal(user.emailVerified, true)
})
