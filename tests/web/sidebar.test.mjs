import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, closeWith, follow, link } from '../../lib/testing/web/page.mjs'
import { sidebar, workspace } from './helpers.mjs'

const sidebarState = async (page) => await page.evaluate(() => document.documentElement.dataset.sidebar)

test('on a computer the sidebar collapses, stays collapsed after a reload and comes back', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const page = await app.signIn('giulia')
  const navigation = sidebar(page)
  const show = button(page, 'Mostra navigazione')
  const collapse = async () => {
    await button(navigation, 'Comprimi navigazione').click()
    await navigation.waitFor({ state: 'hidden' })
  }

  await navigation.waitFor()
  assert.equal(await sidebarState(page), 'expanded')
  assert.equal(await show.isVisible(), false)
  assert.equal(await navigation.evaluate((node) => getComputedStyle(node).transition), 'width 0.2s cubic-bezier(0, 0, 0.2, 1)')

  await collapse()
  await show.waitFor()
  assert.equal(await sidebarState(page), 'collapsed')
  assert.equal(await show.evaluate((node) => document.activeElement === node), true)
  await page.getByRole('button', { name: 'Menu account' }).waitFor({ state: 'detached' })
  await show.focus()
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('nav'))), false)

  await page.reload()
  await show.waitFor()
  assert.equal(await navigation.isVisible(), false)

  await show.click()
  await navigation.waitFor()
  await page.reload()
  await navigation.waitFor()
  assert.equal(await sidebarState(page), 'expanded')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/c/generale')
  assert.equal(await navigation.isVisible(), false)
  await button(page, 'Apri navigazione').click()
  await follow(link(navigation, 'Il mio lavoro'), '/lavoro')
  await navigation.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1440, height: 940 })

  await collapse()
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Apri navigazione').click()
  await closeWith(navigation, 'Chiudi navigazione')
})
