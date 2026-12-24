import assert from 'node:assert/strict'

import { mailbox } from './resend.mjs'

export const captureMail = async (t) => {
  const mail = await mailbox(t)
  Object.assign(process.env, mail.env)
  return mail
}

export const invitationToken = (text) => {
  const token = text.match(/\/invite\?token=(?<token>[\w-]{43})(?!\S)/u)?.groups.token
  assert.ok(token, 'The email should contain one invitation link')
  return token
}

export const postAuth = async (path, body) => {
  const { auth } = await import('../auth.ts')
  const origin = process.env.BETTER_AUTH_URL
  return await auth.handler(
    new Request(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

export const requestCode = async (email, inviteToken) =>
  await postAuth('email-otp/send-verification-otp', { email, type: 'sign-in', inviteToken })

export const receiveCode = async (mail, email, inviteToken) => {
  const response = await requestCode(email, inviteToken)
  assert.equal(response.status, 200, await response.text())
  return mail.receiveCode(email.toLowerCase())
}

export const signIn = async (email, otp, inviteToken) => await postAuth('sign-in/email-otp', { email, otp, inviteToken })
