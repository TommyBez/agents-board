import assert from 'node:assert/strict'
import { test } from 'node:test'
import { format } from 'node:util'

import { signInEmail } from './accounts/emails.tsx'
import { sendEmail } from './email.ts'

test('missing Resend configuration never prints a sign-in code', async (t) => {
  const key = process.env.RESEND_API_KEY
  delete process.env.RESEND_API_KEY
  t.after(() => {
    if (key !== undefined) {
      process.env.RESEND_API_KEY = key
    }
  })
  const printed = []
  for (const level of ['debug', 'log', 'info', 'warn', 'error']) {
    t.mock.method(console, level, (...args) => printed.push(args))
  }
  await assert.rejects(
    sendEmail(signInEmail('giulia@example.test', '987654')),
    (error) => /RESEND_API_KEY/u.test(error.message) && !error.message.includes('987654')
  )
  assert.doesNotMatch(format(printed), /987654/u)
})
