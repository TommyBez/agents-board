import assert from 'node:assert/strict'
import { test } from 'node:test'

import { and, eq } from 'drizzle-orm'

import { session, user, verification } from '../db/schema.ts'
import { captureMail, postAuth, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { expireSignInCodes } from '../testing/time.mjs'
import { createMember, testWorkspace } from '../testing/workspace.mjs'
import { SIGN_IN_CODE } from './credentials.ts'

const { db } = await testWorkspace({ origin: 'https://board.example.test' })
const { auth } = await import('../auth.ts')
const { changeMemberAccess } = await import('./suspension.ts')

const member = async (name, verified = true) => {
  await createMember(db, name, { internal: false, onboarded: false, verified })
  return `${name}@example.test`
}

const sessions = async (id) => await db.$count(session, eq(session.userId, id))

test('a missing mail service rejects requests uniformly without issuing codes', async () => {
  const known = await member('outage')
  await Array.fromAsync([known, 'unknown@example.test'], async (email) => {
    const response = await requestCode(email)
    assert.equal(response.status, 503)
    const { code } = await response.json()
    assert.equal(code, 'EMAIL_UNAVAILABLE')
  })
  assert.equal(await db.$count(verification), 0)
})

test('unknown addresses get the same response but no email or account, including when a server-issued code exists', async (t) => {
  const mail = await captureMail(t)
  const email = 'missing@example.test'
  const response = await requestCode(email)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { success: true })
  assert.equal(await db.$count(verification), 0)
  const otp = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
  assert.partialDeepStrictEqual(await signIn(email, otp), { status: 400, code: 'INVITE_REQUIRED' })
  assert.equal(await db.$count(user, eq(user.email, email)), 0)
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
  const verified = await signIn(email, await receiveCode(mail, email.toUpperCase()))
  assert.partialDeepStrictEqual(verified, { status: 200, user: { id: 'user-existing' } })
  assert.equal(await sessions('user-existing'), 1)
})

test('a suspended account loses sessions and cannot use an in-flight code or receive another until reactivated', async (t) => {
  const mail = await captureMail(t)
  const email = await member('mara')
  assert.partialDeepStrictEqual(await signIn(email, await receiveCode(mail, email)), { status: 200 })
  const inFlight = await receiveCode(mail, email)
  await changeMemberAccess('user-mara', 'suspend')
  assert.equal(await sessions('user-mara'), 0)
  assert.partialDeepStrictEqual(await signIn(email, inFlight), { status: 403, code: 'ACCOUNT_SUSPENDED' })
  const silent = await requestCode(email)
  assert.deepEqual(await silent.json(), { success: true })
  assert.equal(await sessions('user-mara'), 0)
  assert.equal(await mail.count(), 2)
  await changeMemberAccess('user-mara', 'reactivate')
  assert.partialDeepStrictEqual(await signIn(email, await receiveCode(mail, email)), { status: 200 })
})

test('a code is never stored readable, rotates on resend, expires and stops after the allowed mistakes', async (t) => {
  const mail = await captureMail(t)
  const email = await member('limits')
  const first = await receiveCode(mail, email)
  const { rows: stored } = await db.$client.query('SELECT * FROM verification')
  assert.ok(stored.length && !JSON.stringify(stored).includes(first))
  assert.ok(stored.every(({ expiresAt }) => expiresAt.getTime() <= Date.now() + SIGN_IN_CODE.expiresInSeconds * 1000))
  const resent = [await receiveCode(mail, email), await receiveCode(mail, email)]
  assert.ok(resent.some((code) => code !== first))
  const latest = resent.at(-1)
  if (latest !== first) {
    assert.partialDeepStrictEqual(await signIn(email, first), { status: 400 })
  }
  await expireSignInCodes(db)
  assert.partialDeepStrictEqual(await signIn(email, latest), { status: 400 })
  const code = await receiveCode(mail, email)
  const other = code === '000000' ? '000001' : '000000'
  await Array.fromAsync({ length: SIGN_IN_CODE.attempts }, async () => {
    assert.partialDeepStrictEqual(await signIn(email, other), { status: 400 })
  })
  assert.partialDeepStrictEqual(await signIn(email, code), { code: 'TOO_MANY_ATTEMPTS' })
  assert.equal(await sessions('user-limits'), 0)
})

test('only one concurrent redemption issues a session and first access verifies an existing unverified account', async (t) => {
  const email = await member('parallel', false)
  const code = await receiveCode(await captureMail(t), email)
  const calls = await Promise.all([signIn(email, code), signIn(email, code)])
  assert.deepEqual(new Set(calls.map(({ status }) => status)), new Set([200, 400]))
  assert.partialDeepStrictEqual(await signIn(email, code), { status: 400 })
  assert.equal(await sessions('user-parallel'), 1)
  assert.equal(await db.$count(user, and(eq(user.id, 'user-parallel'), eq(user.emailVerified, true))), 1)
})
