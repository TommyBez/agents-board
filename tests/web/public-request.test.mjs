import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft, review } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

test('a public request opens the one space the administrator chooses, and never Internal', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const email = 'anna@example.test'
  const visitor = await app.openPage()
  await visitor.goto('/request-invite')
  await visitor.getByLabel('Email', { exact: true }).fill(email)
  await visitor.getByLabel('Full name').fill('Anna De Rossi')
  await visitor.getByLabel('Who do you work with, and on what? (optional)').fill('With Giulia, on the copy of Aurora.')
  await button(visitor, 'Request an invite').click()
  await visitor.getByText('Request received.').waitFor()
  const notice = await app.mailbox.receive('giulia@example.test')
  assert.match(notice.text, /Anna De Rossi \(anna@example\.test\)[^]+With Giulia, on the copy of Aurora\./u)

  const studio = await app.signIn('giulia')
  await draft(studio, 'Borealis')
  await studio.goto('/admin')
  const request = studio.getByRole('listitem').filter({ hasText: `Anna De Rossi · ${email}` })
  await button(request, 'Approve').click()
  const space = request.getByRole('combobox', { name: 'Space' })
  assert.equal(await space.inputValue(), '')
  assert.deepEqual(await space.locator('option').allTextContents(), ['Choose a space', 'Internal', 'Borealis', '+ New space'])
  const requestEmail = request.getByLabel('Email address')
  assert.equal(await requestEmail.inputValue(), email)
  assert.equal(await requestEmail.isEditable(), false)
  await space.selectOption({ label: '+ New space' })
  await request.getByLabel('Client name').fill('Aurora')
  await request.getByLabel('What will you work on?').fill("Let's review the copy together before publishing.")
  await button(request, 'Create space').click()
  await review(request, 'Client')
  const aurora = `/spaces/${await space.inputValue()}`
  await request.getByRole('heading', { name: `${email} joins Aurora as Client`, exact: true }).waitFor()
  await request.getByText('With Giulia, on the copy of Aurora.', { exact: true }).waitFor()
  await checkLayout(studio, 'public-request-summary')
  await button(request, 'Send invitation to Aurora').click()
  await request.waitFor({ state: 'detached' })
  await studio
    .getByRole('status')
    .filter({ hasText: `Invitation to Aurora sent to ${email}.` })
    .waitFor()

  assert.equal(await studio.getByRole('heading', { name: /Invitation requests/u }).count(), 0)
  await visitor.goto(await app.receiveInvite(email, 'giulia Test'))
  await app.enterCode(visitor, 'anna')
  await visitor.getByRole('heading', { name: 'Join Aurora as Client', exact: true }).waitFor()
  await button(visitor, 'Accept and continue').click()
  await visitor.getByText('Profile visible in Aurora', { exact: true }).waitFor()
  assert.equal(await visitor.getByLabel('First name', { exact: true }).inputValue(), 'Anna')
  assert.equal(await visitor.getByLabel('Last name', { exact: true }).inputValue(), 'De Rossi')
  await visitor.getByText('@anna-de-rossi is available.').waitFor()
  await button(visitor, 'Open Aurora').click()
  await visitor.waitForURL(`**${aurora}/c/general`)
  await visitor.getByRole('region', { name: 'Welcome' }).getByRole('heading', { name: 'Hi Anna', exact: true }).waitFor()
  await visitor.goto('/spaces/internal/c/general')
  await visible(visitor.getByRole('heading', { name: 'Page unavailable', exact: true })).waitFor()
  await visitor.goto('/')
  await visitor.waitForURL(`${app.origin + aurora}/c/general`)
  await visible(visitor.getByRole('textbox', { name: 'Write in #general…' })).waitFor()
  const { rows } = await db.$client.query(
    `SELECT o.name, m.side FROM member m JOIN organization o ON o.id = m."organizationId" JOIN "user" u ON u.id = m."userId" WHERE u.email = $1`,
    [email]
  )
  assert.deepEqual(rows, [{ name: 'Aurora', side: 'client' }])
  assert.deepEqual(app.errors, [])
})
