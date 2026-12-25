import assert from 'node:assert/strict'
import { test } from 'node:test'

import { article, button, choose, closeWith, dialog, follow, until } from '../../lib/testing/web/page.mjs'
import { conversation, createChannel, sidebar, workspace, write } from './helpers.mjs'

const PAGE_SIZE = 25

const isFocused = (element) => document.activeElement === element

test('search pages through messages, follows its scope and opens a result', { timeout: 420_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const page = await app.signIn('giulia')
  const palette = dialog(page, 'Cerca in T-Board')
  const input = palette.getByPlaceholder('Cerca messaggi, canali, persone…')
  const results = palette.getByRole('option').filter({ hasText: 'Nota cometa' })
  const composer = dialog(page, 'Nuovo task')
  await Array.fromAsync({ length: PAGE_SIZE + 1 }, async (_, index) => await write(page, `Nota cometa ${index + 1}`))

  await page.keyboard.press('ControlOrMeta+k')
  await input.fill('cometa')
  await results.nth(PAGE_SIZE - 1).waitFor()
  assert.equal(await results.count(), PAGE_SIZE)
  await button(palette, 'Altri risultati').click()
  await results.nth(PAGE_SIZE).waitFor()
  assert.equal(await results.count(), PAGE_SIZE + 1)

  await results.filter({ hasText: `Nota cometa ${PAGE_SIZE + 1}` }).hover()
  await input.press('Enter')
  await page.waitForURL('/c/generale/conversazione/*?cerca=cometa')
  await palette.waitFor({ state: 'detached' })
  const term = conversation(page).getByRole('searchbox', { name: 'Cerca nella conversazione' })
  const found = article(conversation(page), `Nota cometa ${PAGE_SIZE + 1}`)
  const marks = async (text) => {
    await found.locator('mark', { hasText: text }).waitFor()
    assert.equal(await term.inputValue(), text)
  }
  await marks('cometa')
  await page.goto(page.url().replace('cometa', 'comet'))
  await marks('comet')

  await createChannel(page, 'vuoto')
  await button(page, 'Cerca nel canale').click()
  await input.fill('cometa')
  await palette.getByText('Nessun messaggio trovato.', { exact: true }).waitFor()
  assert.equal(await results.count(), 0)
  await choose(palette.getByRole('combobox', { name: 'Dove cercare' }), 'Tutti i canali')
  await results.first().waitFor()

  await input.press('Escape')
  assert.equal(await input.inputValue(), '')
  await input.press('Escape')
  await palette.waitFor({ state: 'hidden' })
  await until(button(page, 'Cerca nel canale'), isFocused)

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  await composer.waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await page.waitForTimeout(300)
  assert.equal(await palette.count(), 0)
  await closeWith(composer, 'Annulla')

  await page.keyboard.press('ControlOrMeta+k')
  await input.fill('nuovo')
  await palette.getByRole('option', { name: 'Nuovo task' }).click()
  await composer.waitFor()
  assert.match(await composer.getByRole('combobox', { name: 'Canale' }).textContent(), /vuoto/u)
  await button(composer, 'Annulla').click()

  await follow(sidebar(page).getByRole('link', { name: 'In arrivo' }), '/posta')
  await button(sidebar(page), 'Cerca').click()
  await input.fill('cometa')
  await results.first().waitFor()
  await closeWith(palette, 'Chiudi ricerca')
  await until(button(sidebar(page), 'Cerca'), isFocused)
})
