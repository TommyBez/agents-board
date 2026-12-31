import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, review } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember, suspend } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, focused, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })
const tabTo = async (page, locator, steps = 40) => {
  assert.ok(steps > 0, 'The control cannot be reached with the keyboard')
  if (!(await locator.evaluate((element) => element === document.activeElement))) {
    await page.keyboard.press('Tab')
    await tabTo(page, locator, steps - 1)
  }
}

test('the same form invites from the administration and from a space, with the keyboard alone', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  await suspend(db, await createMember(db, 'bruna', { internal: false }))
  const studio = await app.signIn('giulia')

  await studio.goto('/admin')
  const space = studio.getByRole('combobox', { name: 'Space' })
  await space.waitFor()
  assert.deepEqual(await space.locator('option').allTextContents(), ['Choose a space', 'Internal', '+ New space'])
  assert.equal(await space.inputValue(), '')
  await button(studio, 'Send invitation').waitFor()
  assert.equal(await button(studio, 'Send invitation').isDisabled(), true)
  const address = studio.getByLabel('Email address')
  await address.fill('dario@example.test')
  await space.selectOption({ label: '+ New space' })
  assert.equal(new URL(studio.url()).pathname, '/admin')
  await focused(studio, studio.getByLabel('Client name'))
  await studio.getByLabel('Client name').fill('Aurora')
  await studio.getByLabel('What will you work on?').fill('Material for the launch')
  assert.equal(await button(studio, 'Send invitation').isDisabled(), true)
  await button(studio, 'Create space').click()
  await studio.getByRole('radio', { name: 'Client' }).waitFor()
  assert.equal(await address.inputValue(), 'dario@example.test')
  assert.equal(await space.locator('option:checked').textContent(), 'Aurora')

  await studio.goto('/spaces')
  await studio.getByText('New space', { exact: true }).click()
  await studio.getByLabel('Client name').fill('Space in preparation')
  await studio.getByLabel('What will you work on?').fill('Material for the launch')
  await button(studio, 'Save draft').click()
  await button(studio, 'Activate space').waitFor()
  assert.equal(await studio.getByText('Invite person', { exact: true }).count(), 0)

  await studio.goto('/admin')
  assert.equal(await studio.getByRole('radio').count(), 0)
  await space.selectOption({ label: 'Internal' })
  assert.equal(await studio.getByRole('radio').count(), 0)
  await space.selectOption({ label: 'Aurora' })
  assert.equal(await studio.getByRole('radio', { checked: true }).count(), 0)
  await address.fill('bruna@example.test')
  await review(studio, 'Client')
  await studio.getByRole('alert').filter({ hasText: 'This person is suspended from T-Board.' }).waitFor()
  assert.equal(await button(studio, 'Send invitation to Aurora').isDisabled(), true)

  let failOnce = true
  await studio.route('**/api/invitations/review', async (route) => {
    if (failOnce) {
      failOnce = false
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'error' })
      return
    }
    await route.continue()
  })
  await address.focus()
  await studio.keyboard.press('ControlOrMeta+a')
  await studio.keyboard.type('dario@example.test')
  await studio.getByRole('alert').filter({ hasText: 'Check failed.' }).waitFor()
  assert.equal(await button(studio, 'Send invitation to Aurora').isDisabled(), true)
  await button(studio, 'Try again').click()
  await studio.unroute('**/api/invitations/review')

  await address.focus()
  await studio.keyboard.press('Tab')
  await focused(studio, studio.getByRole('radio', { name: 'Client' }))
  await studio.keyboard.press('Tab')
  await focused(studio, studio.getByRole('checkbox', { name: 'Can connect their agent' }))
  await studio.keyboard.press('Space')
  const summary = heading(studio, 'dario@example.test joins Aurora as Client')
  await summary.waitFor()
  await studio.getByText(/^Public channels \(with history\): .+\. Private channels and other spaces are excluded\.$/u).waitFor()
  await studio.getByText('Can write, without connecting agents · Valid for 7 days.', { exact: true }).waitFor()
  await checkLayout(studio, 'invite-summary')
  await studio.setViewportSize(DESKTOP)
  assert.equal(await address.inputValue(), 'dario@example.test')
  await studio.getByRole('checkbox', { name: 'Can connect their agent' }).focus()
  await studio.keyboard.press('Space')
  await studio.getByText('Can write and connect their own agent · Valid for 7 days.', { exact: true }).waitFor()
  await tabTo(studio, button(studio, 'Send invitation to Aurora'))
  await studio.keyboard.press('Enter')
  const sent = studio.getByRole('status').filter({ hasText: 'Invitation to Aurora sent to dario@example.test.' })
  await focused(studio, sent)
  await app.receiveInvite('dario@example.test', 'giulia Test')
  await button(studio, 'Invite another person').click()
  await focused(studio, space)
  assert.equal(await space.inputValue(), '')
  assert.equal(await address.inputValue(), '')

  await studio.goto('/spaces/internal/access')
  await studio.getByText('Invite person', { exact: true }).click()
  const invite = studio.locator('form').filter({ has: studio.getByLabel('Email address') })
  await invite.getByLabel('Email address').fill('luca@example.test')
  assert.equal(await invite.getByRole('radio').count(), 0)
  await heading(studio, 'luca@example.test joins Internal as Team').waitFor()
  await studio.getByText(/^Team public channels \(with history\): #general\. Private channels and other spaces are excluded\.$/u).waitFor()
  await button(studio, 'Send invitation to Internal').click()
  await studio.getByText('Invitation to Internal sent to luca@example.test.', { exact: true }).waitFor()
  const row = studio.getByRole('listitem').filter({ hasText: 'luca@example.test' })
  await row.getByText('Sent · Team', { exact: true }).waitFor()
  await row.getByRole('button', { name: 'Resend', description: 'luca@example.test' }).click()
  await row.getByText('Invitation to Internal sent to luca@example.test.', { exact: true }).waitFor()
  await focused(studio, row)
  await button(row, 'Revoke invitation').click()
  await row.getByText('Revoked · Team', { exact: true }).waitFor()
  await row.getByText('Invitation revoked.', { exact: true }).waitFor()
  await focused(studio, row)
  assert.equal(await row.getByRole('button').count(), 0)
  assert.deepEqual(app.errors, [])
})
