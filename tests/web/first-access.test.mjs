import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endAdminAccessCooldown, expireInvitation } from '../../lib/testing/time.mjs'
import { button, link } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, focused, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })

test('the administrator enters Internal from the first link that still works', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, [])
  const email = 'giulia@example.test'
  const admin = await app.openPage()
  const requestLink = async () => {
    await button(admin, 'I’m the admin').click()
    await admin.getByText('Request received.').waitFor()
    return await app.receiveInvite(email)
  }
  await admin.goto('/sign-up/admin')
  const first = await requestLink()
  await expireInvitation(db, email)
  await endAdminAccessCooldown(db)
  await admin.goto(first)
  await admin.getByText('The sign-in link is no longer valid. Ask for another one.', { exact: true }).waitFor()
  await link(admin, 'Get the sign-in link').click()
  await admin.waitForURL('**/sign-up/admin')
  await admin.goto(await requestLink())
  const steps = admin.getByRole('list', { name: 'First sign-in' })
  await steps.waitFor()
  await app.enterCode(admin, 'giulia')
  await focused(admin, heading(admin, 'Join Internal as manager'))
  assert.equal(await steps.locator('[aria-current="step"]').textContent(), 'Confirm')
  await checkLayout(admin, 'first-access-confirm')
  await admin.setViewportSize(DESKTOP)
  await button(admin, 'Accept and continue').click()
  await admin.waitForURL('**/onboarding?space=internal')
  await admin.getByText('Profile visible in Internal', { exact: true }).waitFor()
  assert.equal(await steps.locator('[aria-current="step"]').textContent(), 'Profile')
  await checkLayout(admin, 'first-access-profile')
  await admin.setViewportSize(DESKTOP)
  await admin.getByLabel('First name', { exact: true }).fill('Giulia')
  await admin.getByLabel('Last name', { exact: true }).fill('Mori')
  await button(admin, 'Open Internal').click()
  await admin.waitForURL('**/c/general')
  await visible(link(admin, 'Access')).first().waitFor()
  assert.deepEqual(app.errors, [])
})
