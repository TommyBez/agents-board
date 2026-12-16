import assert from 'node:assert/strict'
import { mailbox } from './resend.mjs'

process.env.VERIFICATION_IP_RATE_LIMIT_ID = ''
process.env.VERIFICATION_EMAIL_RATE_LIMIT_ID = ''
process.env.RESEND_API_KEY = ''

export async function captureMail(t) {
  const mail = await mailbox(t)
  Object.assign(process.env, mail.env, { EMAIL_FROM: 'T-Board <no-reply@example.test>' })
  return mail
}

export async function postAuth(path, body) {
  const { auth } = await import('../auth.ts')
  const origin = process.env.BETTER_AUTH_URL
  return auth.handler(
    new Request(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

export function requestCode(email, inviteToken) {
  return postAuth('email-otp/send-verification-otp', { email, type: 'sign-in', inviteToken })
}

export async function receiveCode(mail, email, inviteToken) {
  const response = await requestCode(email, inviteToken)
  assert.equal(response.status, 200, await response.text())
  const message = await mail.receive(email.toLowerCase())
  const code = message.text.match(/^([0-9]{6})$/m)?.[1]
  assert.ok(code, 'The code must be a single copyable six-digit number')
  return code
}

export function signIn(email, otp, inviteToken) {
  return postAuth('sign-in/email-otp', { email, otp, inviteToken })
}
