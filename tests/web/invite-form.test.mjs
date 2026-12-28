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
  const space = studio.getByRole('combobox', { name: 'Spazio' })
  await space.waitFor()
  assert.deepEqual(await space.locator('option').allTextContents(), ['Scegli uno spazio', 'Interno', '+ Nuovo spazio'])
  assert.equal(await space.inputValue(), '')
  await button(studio, 'Invia invito').waitFor()
  assert.equal(await button(studio, 'Invia invito').isDisabled(), true)
  const address = studio.getByLabel('Indirizzo email')
  await address.fill('dario@example.test')
  await space.selectOption({ label: '+ Nuovo spazio' })
  assert.equal(new URL(studio.url()).pathname, '/admin')
  await focused(studio, studio.getByLabel('Nome del cliente'))
  await studio.getByLabel('Nome del cliente').fill('Aurora')
  await studio.getByLabel('Su cosa lavorerete?').fill('Materiale per il lancio')
  assert.equal(await button(studio, 'Invia invito').isDisabled(), true)
  await button(studio, 'Crea spazio').click()
  await studio.getByRole('radio', { name: 'Cliente' }).waitFor()
  assert.equal(await address.inputValue(), 'dario@example.test')
  assert.equal(await space.locator('option:checked').textContent(), 'Aurora')

  await studio.goto('/spazi')
  await studio.getByText('Nuovo spazio', { exact: true }).click()
  await studio.getByLabel('Nome del cliente').fill('Spazio in preparazione')
  await studio.getByLabel('Su cosa lavorerete?').fill('Materiale per il lancio')
  await button(studio, 'Salva bozza').click()
  await button(studio, 'Attiva spazio').waitFor()
  assert.equal(await studio.getByText('Invita persona', { exact: true }).count(), 0)

  await studio.goto('/admin')
  assert.equal(await studio.getByRole('radio').count(), 0)
  await space.selectOption({ label: 'Interno' })
  assert.equal(await studio.getByRole('radio').count(), 0)
  await space.selectOption({ label: 'Aurora' })
  assert.equal(await studio.getByRole('radio', { checked: true }).count(), 0)
  await address.fill('bruna@example.test')
  await review(studio, 'Cliente')
  await studio.getByRole('alert').filter({ hasText: 'Questa persona è sospesa da T-Board.' }).waitFor()
  assert.equal(await button(studio, 'Invia invito in Aurora').isDisabled(), true)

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
  await studio.getByRole('alert').filter({ hasText: 'Controllo non riuscito.' }).waitFor()
  assert.equal(await button(studio, 'Invia invito in Aurora').isDisabled(), true)
  await button(studio, 'Riprova').click()
  await studio.unroute('**/api/invitations/review')

  await address.focus()
  await studio.keyboard.press('Tab')
  await focused(studio, studio.getByRole('radio', { name: 'Cliente' }))
  await studio.keyboard.press('Tab')
  await focused(studio, studio.getByRole('checkbox', { name: 'Può collegare il proprio agente' }))
  await studio.keyboard.press('Space')
  const summary = heading(studio, 'dario@example.test entra in Aurora come Cliente')
  await summary.waitFor()
  await studio.getByText(/^Canali pubblici \(con cronologia\): .+\. Esclusi canali privati e altri spazi\.$/u).waitFor()
  await studio.getByText('Può scrivere, senza collegare agenti · Valido 7 giorni.', { exact: true }).waitFor()
  await checkLayout(studio, 'invite-summary')
  await studio.setViewportSize(DESKTOP)
  assert.equal(await address.inputValue(), 'dario@example.test')
  await studio.getByRole('checkbox', { name: 'Può collegare il proprio agente' }).focus()
  await studio.keyboard.press('Space')
  await studio.getByText('Può scrivere e collegare il proprio agente · Valido 7 giorni.', { exact: true }).waitFor()
  await tabTo(studio, button(studio, 'Invia invito in Aurora'))
  await studio.keyboard.press('Enter')
  const sent = studio.getByRole('status').filter({ hasText: 'Invito in Aurora inviato a dario@example.test.' })
  await focused(studio, sent)
  await app.receiveInvite('dario@example.test', 'giulia Test')
  await button(studio, 'Invita un’altra persona').click()
  await focused(studio, space)
  assert.equal(await space.inputValue(), '')
  assert.equal(await address.inputValue(), '')

  await studio.goto('/spazi/interno/accessi')
  await studio.getByText('Invita persona', { exact: true }).click()
  const invite = studio.locator('form').filter({ has: studio.getByLabel('Indirizzo email') })
  await invite.getByLabel('Indirizzo email').fill('luca@example.test')
  assert.equal(await invite.getByRole('radio').count(), 0)
  await heading(studio, 'luca@example.test entra in Interno come Team').waitFor()
  await studio.getByText(/^Canali pubblici del team \(con cronologia\): #generale\. Esclusi canali privati e altri spazi\.$/u).waitFor()
  await button(studio, 'Invia invito in Interno').click()
  await studio.getByText('Invito in Interno inviato a luca@example.test.', { exact: true }).waitFor()
  const row = studio.getByRole('listitem').filter({ hasText: 'luca@example.test' })
  await row.getByText('Inviato · Team', { exact: true }).waitFor()
  await row.getByRole('button', { name: 'Reinvia', description: 'luca@example.test' }).click()
  await row.getByText('Invito in Interno inviato a luca@example.test.', { exact: true }).waitFor()
  await focused(studio, row)
  await button(row, 'Revoca invito').click()
  await row.getByText('Revocato · Team', { exact: true }).waitFor()
  await row.getByText('Invito revocato.', { exact: true }).waitFor()
  await focused(studio, row)
  assert.equal(await row.getByRole('button').count(), 0)
  assert.deepEqual(app.errors, [])
})
