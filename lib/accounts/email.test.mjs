import assert from 'node:assert/strict'
import { test } from 'node:test'
import { format } from 'node:util'

import { createElement } from 'react'
import { render, toPlainText } from 'react-email'

import { formatDate } from '../dates.ts'
import { sendEmail } from '../email.ts'
import { SIGN_IN_CODE } from './credentials.ts'

const { default: AdminAccessEmail } = await import('../../emails/admin-access.tsx')
const { default: InviteRequestEmail } = await import('../../emails/invite-request.tsx')
const { default: InviteEmail } = await import('../../emails/invite.tsx')
const { default: SignInEmail } = await import('../../emails/sign-in.tsx')

const address = 'giulia@example.test'
const expires = formatDate(new Date('2026-12-16T14:00:00Z'), 'dayTime')
const link = 'https://board.example.test/sign-up?invite=one-use'
const admin = 'https://board.example.test/admin'

const readEmail = async (template, props) => {
  const html = await render(createElement(template, props))
  const text = toPlainText(html)
  assert.match(html, /<html [^>]*lang="it"/u)
  assert.ok(Buffer.byteLength(html) < 102_400)
  assert.doesNotMatch(html, /<script|<iframe|<form|<input|password|undefined/iu)
  assert.match(html, /<img[^>]*src="https?:\/\/[^"]+\/icon\.png"/u)
  return { html, text }
}

test('React Email keeps leading zeroes, with a copyable code outside the subject and preview', async () => {
  const code = '000124'
  const { html, text } = await readEmail(SignInEmail, { code })
  assert.ok(!SignInEmail.subject.includes(code))
  assert.ok(!html.slice(0, html.indexOf('<h1')).includes(code))
  assert.equal(html.split(code).length, 2)
  assert.match(text, /^000124$/mu)
  assert.ok(text.includes(`${SIGN_IN_CODE.expiresInSeconds / 60} minuti`))
  assert.doesNotMatch(html, /href=/iu)
})

test('invitations render one usable text link, an HTML fallback and the expiration in Rome', async () => {
  const messages = [
    readEmail(InviteEmail, { url: link, expires, inviter: 'Giulia & Co' }),
    readEmail(AdminAccessEmail, { url: link, expires }),
  ]
  for (const { html, text } of await Promise.all(messages)) {
    assert.equal(text.split(link).length, 2)
    assert.equal(html.split(`href="${link}"`).length, 3)
    assert.match(text, /16 dicembre 2026.*15:00 \(ora italiana\)/u)
  }
})

test('a request keeps arbitrary notes as text and the administrator action goes to T-Board', async () => {
  const { html, text } = await readEmail(InviteRequestEmail, {
    email: 'ada@example.test',
    name: 'Ada <Test>',
    note: '<script>action()</script>\nEsempio & prova',
    url: admin,
  })
  assert.ok(html.includes('&lt;script&gt;action()&lt;/script&gt;'))
  assert.ok(text.includes('Ada <Test>'))
  assert.ok(text.includes('ada@example.test'))
  assert.ok(text.includes('Esempio & prova'))
  assert.equal(text.split(admin).length, 2)
})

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
    sendEmail(address, SignInEmail, { code: '987654' }),
    (error) => /RESEND_API_KEY/u.test(error.message) && !error.message.includes('987654')
  )
  assert.doesNotMatch(format(printed), /987654/u)
})
