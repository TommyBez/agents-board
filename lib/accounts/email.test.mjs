import assert from 'node:assert/strict'
import { test } from 'node:test'

import { render, toPlainText } from 'react-email'

import { invitationEmail, reminderEmail } from '../spaces/emails.tsx'
import { INTERNAL } from '../spaces/identity.ts'
import { SIGN_IN_CODE } from './credentials.ts'
import { adminAccessEmail, inviteRequestNotice, signInEmail } from './emails.tsx'

const address = 'giulia@example.test'
const expires = new Date('2026-12-16T14:00:00Z')
const link = 'https://board.example.test/invite?token=one-use'
const admin = 'https://board.example.test/admin'

const readEmail = async (message) => {
  const html = await render(message.template)
  const text = toPlainText(html)
  assert.equal(message.to, address)
  assert.match(html, /<html [^>]*lang="it"/u)
  assert.ok(Buffer.byteLength(html) < 102_400)
  assert.doesNotMatch(html, /<script|<iframe|<form|<input|password|undefined/iu)
  assert.match(html, /<img[^>]*src="https?:\/\/[^"]+\/icon\.png"/u)
  return { html, text }
}

test('React Email keeps leading zeroes, with a copyable code outside the subject and preview', async () => {
  const code = '000124'
  const message = signInEmail(address, code)
  const { html, text } = await readEmail(message)
  assert.ok(!message.subject.includes(code))
  assert.ok(!html.slice(0, html.indexOf('<h1')).includes(code))
  assert.equal(html.split(code).length, 2)
  assert.match(text, /^000124$/mu)
  assert.ok(text.includes(`${SIGN_IN_CODE.expiresInSeconds / 60} minuti`))
  assert.doesNotMatch(html, /href=/iu)
})

test('invitations render one usable text link, an HTML fallback and the expiration in Rome', async () => {
  const inviter = { firstName: 'Giulia', lastName: '& Co' }
  const invitation = (space, side) => invitationEmail(address, { inviter, space, side, url: link, expiresAt: expires })
  const aurora = { id: 'aurora', name: 'Aurora', purpose: 'Rivediamo i testi' }
  const interno = { id: INTERNAL, name: 'Interno', purpose: 'Il lavoro quotidiano del team' }
  const messages = [invitation(aurora, 'client'), invitation(interno, 'team'), adminAccessEmail(address, link, expires)]
  assert.deepEqual(
    messages.map(({ subject }) => subject),
    ['Giulia ti invita in Aurora su T-Board', 'Giulia ti invita in Interno su T-Board', 'Accesso amministratore a T-Board']
  )
  for (const { html, text } of await Promise.all(messages.map(readEmail))) {
    assert.equal(text.split(link).length, 2)
    assert.equal(html.split(`href="${link}"`).length, 3)
    assert.match(text, /16 dicembre 2026.*15:00 \(ora italiana\)/u)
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
      admin
    )
  )
  assert.ok(html.includes('&lt;script&gt;action()&lt;/script&gt;'))
  assert.ok(text.includes('Ada <Test>'))
  assert.ok(text.includes('ada@example.test'))
  assert.ok(text.includes('Esempio & prova'))
  assert.equal(text.split(admin).length, 2)
})

test('a reminder links to the task and explains that opening it does not confirm a decision', async () => {
  const task = 'https://board.example.test/spazi/s-aurora/apri/42'
  const message = reminderEmail(address, task)
  const { html, text } = await readEmail(message)
  assert.equal(message.subject, 'Un promemoria da T-Board')
  assert.equal(text.split(task).length, 2)
  assert.equal(html.split(`href="${task}"`).length, 3)
  assert.match(html, /Apri il task/u)
  for (const body of [html, text]) {
    assert.ok(body.includes('Aprire il link non conferma alcuna decisione.'))
  }
})
