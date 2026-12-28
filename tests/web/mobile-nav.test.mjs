import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkLayout, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const coversItsBox = (panel) => {
  const { left, top, width, height } = panel.getBoundingClientRect()
  const steps = Array.from({ length: 19 }, (_, index) => (index + 1) / 20)
  return steps.every((x) => steps.every((y) => panel.contains(document.elementFromPoint(left + width * x, top + height * y))))
}

test('on a phone the sidebar is a drawer and a thread covers the list', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const page = await app.signIn('giulia', { viewport: { width: 390, height: 844 }, hasTouch: true })
  const navigation = page.getByRole('navigation', { name: 'Navigazione' })
  const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()
  const feed = page.getByLabel('Messaggi in #generale')

  assert.equal(await navigation.isVisible(), false)
  await button(page, 'Apri navigazione').click()
  await navigation.waitFor()
  await navigation.getByRole('link', { name: 'Il mio lavoro', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/lavoro')
  await navigation.waitFor({ state: 'hidden' })
  await heading('Il mio lavoro').waitFor()

  await button(page, 'Apri navigazione').click()
  await navigation.waitFor()
  await button(navigation, 'Chiudi navigazione').click()
  await navigation.waitFor({ state: 'hidden' })

  await button(page, 'Apri navigazione').click()
  await navigation.getByRole('link', { name: 'generale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await navigation.waitFor({ state: 'hidden' })
  await heading('generale').waitFor()

  await button(page, 'Apri navigazione').click()
  await button(navigation, 'Cerca').click()
  const search = page.getByRole('dialog', { name: 'Cerca in T-Board' }).getByPlaceholder('Cerca messaggi, canali, persone…')
  await search.fill('Il mio')
  await search.press('Enter')
  await page.waitForURL((url) => url.pathname === '/spazi/interno/lavoro')
  await heading('Il mio lavoro').waitFor()
  await navigation.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#sidebar').evaluate((node) => node.matches(':popover-open')), false)
  await button(page, 'Apri navigazione').click()
  await navigation.getByRole('link', { name: 'generale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await heading('generale').waitFor()

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  const composer = page.getByRole('dialog', { name: 'Nuovo task' })
  await composer.waitFor()
  await page.keyboard.press('Escape')
  await composer.waitFor({ state: 'hidden' })

  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill('Dal telefono')
  await button(page, 'Invia').click()
  const message = visible(page.getByRole('article').filter({ hasText: 'Dal telefono' })).first()
  await message.waitFor()
  const id = await message.getAttribute('data-message-id')
  assert.ok(id)
  assert.equal(await visible(message.getByRole('button', { name: 'Aggiungi reazione' })).count(), 0)
  await button(message, 'Altre azioni').click()
  await page.getByRole('menu').getByRole('group', { name: 'Reazioni' }).waitFor()
  await page.getByRole('menuitem', { name: 'Rispondi' }).click()
  await page.waitForURL((url) => url.pathname === `/spazi/interno/c/generale/conversazione/${id}`)
  const panel = visible(page.getByRole('region', { name: 'Conversazione' }))
  await panel.waitFor()
  assert.deepEqual(await panel.boundingBox(), { x: 0, y: 0, width: 390, height: 844 })
  assert.equal(await panel.evaluate(coversItsBox), true, 'nothing of the list shows above the thread')

  await visible(page.getByRole('link', { name: 'Chiudi conversazione' })).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await panel.waitFor({ state: 'hidden' })
  await visible(feed).waitFor()
  await heading('generale').waitFor()

  const screens = [
    ['/spazi/interno/c/generale', 'generale'],
    [`/spazi/interno/c/generale/conversazione/${id}`, 'generale'],
    ['/spazi/interno/c/generale/task', 'generale'],
    ['/spazi/interno/posta', 'In arrivo'],
    ['/spazi/interno/lavoro', 'Il mio lavoro'],
    ['/spazi/interno/progetti', 'Progetti'],
    ['/spazi/interno/programmati', 'Programmati'],
    ['/spazi/interno/persone', 'Persone e agenti'],
    ['/spazi/interno/persone/giulia', /^Task di /u],
    ['/spazi/interno/accessi', 'Accessi'],
  ]
  await Array.fromAsync(screens, async ([path, title]) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    await visible(page.getByRole('heading', { name: title, level: 1 }))
      .first()
      .waitFor()
    await checkLayout(page, `mobile${path.replace(id, 'aperta').replaceAll('/', '-')}`)
  })
  assert.deepEqual(app.errors, [])
})
