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
  assert.match(html, /<html [^>]*lang="en"/u)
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
  assert.ok(text.includes(`${SIGN_IN_CODE.expiresInSeconds / 60} minutes`))
  assert.doesNotMatch(html, /href=/iu)
})

test('invitations render one usable text link, an HTML fallback and the expiration in Rome', async () => {
  const inviter = { firstName: 'Giulia', lastName: '& Co' }
  const invitation = (space, side) => invitationEmail(address, { inviter, space, side, url: link, expiresAt: expires })
  const aurora = { id: 'aurora', name: 'Aurora', purpose: 'Let’s review the copy' }
  const internal = { id: INTERNAL, name: 'Internal', purpose: 'The team’s day-to-day work' }
  const messages = [invitation(aurora, 'client'), invitation(internal, 'team'), adminAccessEmail(address, link, expires)]
  assert.deepEqual(
    messages.map(({ subject }) => subject),
    ['Giulia invites you to Aurora on T-Board', 'Giulia invites you to Internal on T-Board', 'Admin access to T-Board']
  )
  for (const { html, text } of await Promise.all(messages.map(readEmail))) {
    assert.equal(text.split(link).length, 2)
    assert.equal(html.split(`href="${link}"`).length, 3)
    assert.match(text, /16 December 2026.*15:00 \(Italian time\)/u)
  }
})

test('a request keeps arbitrary notes as text and the administrator action goes to T-Board', async () => {
  const { html, text } = await readEmail(
    inviteRequestNotice(
      address,
      {
        email: 'ada@example.test',
        name: 'Ada <Test>',
        note: '<script>action()</script>\nExample & test',
      },
      admin
    )
  )
  assert.ok(html.includes('&lt;script&gt;action()&lt;/script&gt;'))
  assert.ok(text.includes('Ada <Test>'))
  assert.ok(text.includes('ada@example.test'))
  assert.ok(text.includes('Example & test'))
  assert.equal(text.split(admin).length, 2)
})

test('a reminder links to the task and explains that opening it does not confirm a decision', async () => {
  const task = 'https://board.example.test/spaces/s-aurora/open/42'
  const message = reminderEmail(address, task)
  const { html, text } = await readEmail(message)
  assert.equal(message.subject, 'A reminder from T-Board')
  assert.equal(text.split(task).length, 2)
  assert.equal(html.split(`href="${task}"`).length, 3)
  assert.match(html, /Open the task/u)
  for (const body of [html, text]) {
    assert.ok(body.includes('Opening the link does not confirm any decision.'))
  }
})
