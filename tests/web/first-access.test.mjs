import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endAdminAccessCooldown, expireInvitation } from '../../lib/testing/time.mjs'
import { button, link } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, focused, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })

test('the administrator enters Interno from the first link that still works', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, [])
  const email = 'giulia@example.test'
  const admin = await app.openPage()
  const requestLink = async () => {
    await button(admin, 'Sono l’amministratore').click()
    await admin.getByText('Richiesta ricevuta.').waitFor()
    return await app.receiveInvite(email)
  }
  await admin.goto('/sign-up/admin')
  const first = await requestLink()
  await expireInvitation(db, email)
  await endAdminAccessCooldown(db)
  await admin.goto(first)
  await admin.getByText('Il link di accesso non è più valido. Chiedine un altro.', { exact: true }).waitFor()
  await link(admin, 'Ricevi il link di accesso').click()
  await admin.waitForURL('**/sign-up/admin')
  await admin.goto(await requestLink())
  const steps = admin.getByRole('list', { name: 'Primo accesso' })
  await steps.waitFor()
  await app.enterCode(admin, 'giulia')
  await focused(admin, heading(admin, 'Entri in Interno come gestore'))
  assert.equal(await steps.locator('[aria-current="step"]').textContent(), 'Conferma')
  await checkLayout(admin, 'first-access-confirm')
  await admin.setViewportSize(DESKTOP)
  await button(admin, 'Accetta e continua').click()
  await admin.waitForURL('**/onboarding?spazio=interno')
  await admin.getByText('Profilo visibile in Interno', { exact: true }).waitFor()
  assert.equal(await steps.locator('[aria-current="step"]').textContent(), 'Profilo')
  await checkLayout(admin, 'first-access-profile')
  await admin.setViewportSize(DESKTOP)
  await admin.getByLabel('Nome', { exact: true }).fill('Giulia')
  await admin.getByLabel('Cognome', { exact: true }).fill('Mori')
  await button(admin, 'Entra in Interno').click()
  await admin.waitForURL('**/c/generale')
  await visible(link(admin, 'Accessi')).first().waitFor()
  assert.deepEqual(app.errors, [])
})
