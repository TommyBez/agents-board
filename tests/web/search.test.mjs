import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { visible, workspace } from './helpers.mjs'

const PAGE_SIZE = 25

const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()
const focusReturnsTo = async (trigger) => {
  await trigger.page().waitForFunction((element) => document.activeElement === element, await trigger.elementHandle())
}

const palette = (page) => {
  const dialog = page.getByRole('dialog', { name: 'Cerca in T-Board' })
  return {
    dialog,
    input: dialog.getByRole('combobox', { name: 'Cerca in T-Board' }),
    results: dialog.getByRole('option').filter({ hasText: 'Nota cometa' }),
  }
}

test('search pages through messages, follows its scope and opens a result', { timeout: 420_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  process.env.BOARD_URL = app.boardUrl
  const author = board({}).as('giulia')
  const notes = Array.from({ length: PAGE_SIZE }, (_, index) => `Nota cometa ${index + 1}`)
  await Promise.all(notes.map(async (text) => await author.post('generale', { text, noSync: true })))
  const page = await app.openInterno('giulia')
  const last = `Nota cometa ${PAGE_SIZE + 1}`
  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(last)
  await button(page, 'Invia').click()
  await Promise.all(
    [...notes, last].map(async (text) => {
      await visible(page.getByText(text, { exact: true }))
        .first()
        .waitFor()
    })
  )

  await page.keyboard.press('ControlOrMeta+k')
  const search = palette(page)
  await search.input.fill('cometa')
  await search.results.nth(PAGE_SIZE - 1).waitFor()
  assert.equal(await search.results.count(), PAGE_SIZE)
  await search.dialog.getByRole('button', { name: 'Altri risultati', exact: true }).click()
  await search.results.nth(PAGE_SIZE).waitFor()
  assert.equal(await search.results.count(), PAGE_SIZE + 1)

  await search.results.filter({ hasText: `Nota cometa ${PAGE_SIZE + 1}` }).hover()
  await search.input.press('Enter')
  await page.waitForURL(
    (url) => /^\/spazi\/interno\/c\/generale\/conversazione\/[^/]+$/u.test(url.pathname) && url.searchParams.get('cerca') === 'cometa'
  )
  await search.dialog.waitFor({ state: 'detached' })
  const panel = page.getByRole('region', { name: 'Conversazione' })
  assert.equal(await panel.getByRole('searchbox', { name: 'Cerca nella conversazione' }).inputValue(), 'cometa')
  await panel.locator('mark').filter({ hasText: 'cometa' }).first().waitFor()
  await visible(panel.getByText(`Nota cometa ${PAGE_SIZE + 1}`))
    .first()
    .waitFor()

  await page.getByRole('button', { name: 'Nuovo canale', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Nome del canale').fill('vuoto')
  await page.getByRole('dialog').getByRole('button', { name: 'Crea canale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/vuoto')

  await button(page, 'Cerca nel canale').click()
  assert.equal(await search.input.getAttribute('placeholder'), 'Cerca in #vuoto…')
  await search.input.fill('cometa')
  await search.dialog.getByText('Nessun messaggio trovato.', { exact: true }).waitFor()
  assert.equal(await search.results.count(), 0)
  await search.dialog.getByRole('combobox', { name: 'Dove cercare' }).click()
  await page.getByRole('option', { name: 'Tutti i canali', exact: true }).click()
  assert.equal(await search.input.getAttribute('placeholder'), 'Cerca messaggi, canali, persone…')
  await search.results.first().waitFor()

  await search.input.fill('@giu')
  await search.dialog.getByRole('option', { name: /@giulia/u }).waitFor()
  assert.equal(await search.dialog.getByRole('option', { name: /^generale$/u }).count(), 0)
  assert.equal(await search.dialog.getByRole('option', { name: 'Posta' }).count(), 0)

  await search.input.fill('#gen')
  await search.dialog.getByRole('option', { name: /^generale$/u }).waitFor()
  assert.equal(await search.dialog.getByRole('option', { name: /@giulia/u }).count(), 0)
  assert.equal(await search.dialog.getByRole('option', { name: 'Posta' }).count(), 0)

  await search.input.fill('cometa')
  await search.results.first().waitFor()

  await search.input.press('Escape')
  assert.equal(await search.input.inputValue(), '')
  await search.input.press('Escape')
  await search.dialog.waitFor({ state: 'hidden' })
  await focusReturnsTo(button(page, 'Cerca nel canale'))

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  const composer = page.getByRole('dialog', { name: 'Nuovo task' })
  await composer.waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await page.waitForTimeout(300)
  assert.equal(await search.dialog.count(), 0)
  await composer.getByRole('button', { name: 'Annulla', exact: true }).click()
  await composer.waitFor({ state: 'hidden' })

  await page.keyboard.press('ControlOrMeta+k')
  await search.dialog.getByRole('combobox', { name: 'Dove cercare' }).click()
  await page.getByRole('option', { name: '#generale', exact: true }).click()
  await search.input.fill('nuovo')
  await search.dialog.getByRole('option', { name: 'Nuovo task' }).click()
  await composer.waitFor()
  assert.match(await composer.getByRole('combobox', { name: 'Canale' }).textContent(), /generale/u)
  await composer.getByRole('button', { name: 'Annulla', exact: true }).click()

  await visible(page.getByRole('link', { name: 'Posta' })).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/posta')
  await button(page, 'Cerca').click()
  await search.input.fill('cometa')
  await search.results.first().waitFor()
  await search.dialog.getByRole('button', { name: 'Chiudi ricerca', exact: true }).click()
  await search.dialog.waitFor({ state: 'hidden' })
  await focusReturnsTo(button(page, 'Cerca'))
  assert.deepEqual(app.errors, [])
})
