import assert from 'node:assert/strict'
import { test } from 'node:test'
import { render, toPlainText } from 'react-email'
import { adminAccessEmail, inviteEmail, inviteRequestNotice, sendEmail, signInEmail } from '../email.tsx'

const address = 'giulia@example.test'
const expires = new Date('2026-12-16T14:00:00Z')
const link = 'https://board.example.test/sign-up?invite=one-use'
const admin = 'https://board.example.test/admin'

async function readEmail(message) {
  const html = await render(message.template)
  const text = toPlainText(html)
  assert.equal(message.to, address)
  assert.match(html, /<html [^>]*lang="it"/)
  assert.ok(Buffer.byteLength(html) < 102_400)
  assert.doesNotMatch(html, /<script|<iframe|<form|<input|password|undefined/i)
  assert.ok(text.includes('T-Board'))
  assert.match(html, /<img[^>]*src="https?:\/\/[^"]+\/icon\.png"/)
  return { html, text }
}

test('React Email keeps leading zeroes, with a copyable code outside the subject and preview', async () => {
  const code = '000124'
  const message = signInEmail(address, code)
  const { html, text } = await readEmail(message)
  assert.ok(!message.subject.includes(code))
  assert.ok(!html.slice(0, html.indexOf('<h1')).includes(code))
  assert.equal(html.split(code).length, 2)
  assert.match(text, /^000124$/m)
  assert.match(text, /5 minuti/)
  assert.match(text, /nemmeno con un agente/)
  assert.doesNotMatch(html, /href=/i)
})

test('invitations render one usable text link, an HTML fallback and the expiration in Rome', async () => {
  for (const message of [inviteEmail(address, link, expires, 'Giulia & Co'), adminAccessEmail(address, link, expires)]) {
    const { html, text } = await readEmail(message)
    assert.equal(text.split(link).length, 2)
    assert.equal(html.split(`href="${link}"`).length, 3)
    assert.match(text, /16 dicembre 2026.*15:00 \(ora italiana\)/)
    assert.match(text, /codice/)
  }
})

test('a request keeps arbitrary notes as text and the administrator action goes to T-Board', async () => {
  const { html, text } = await readEmail(
    inviteRequestNotice(
      address,
      {
        email: 'ada@example.test',
        name: 'Ada <Test>',
        note: '<script>action()</script>\nEsempio & prova',
      },
      admin,
    ),
  )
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
    if (key !== undefined) process.env.RESEND_API_KEY = key
  })
  const log = t.mock.method(console, 'log', () => {})
  await assert.rejects(() => sendEmail(signInEmail(address, '987654')), /RESEND_API_KEY/)
  assert.equal(log.mock.callCount(), 0)
})
