import assert from 'node:assert/strict'
import { mailbox } from './resend.mjs'

export async function captureMail(t) {
  const mail = await mailbox(t)
  Object.assign(process.env, mail.env)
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
  return mail.receiveCode(email.toLowerCase())
}

export function signIn(email, otp, inviteToken) {
  return postAuth('sign-in/email-otp', { email, otp, inviteToken })
}
