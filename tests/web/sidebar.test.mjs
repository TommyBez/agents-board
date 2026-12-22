import assert from 'node:assert/strict'
import { test } from 'node:test'

import { visible, workspace } from './helpers.mjs'

const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()

const sidebarState = async (page) => await page.evaluate(() => document.documentElement.dataset.sidebar)

test('on a computer the sidebar collapses, stays collapsed after a reload and comes back', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const page = await app.signIn('giulia', { viewport: { width: 1440, height: 940 } })
  const navigation = page.getByRole('navigation', { name: 'Navigazione' })
  const show = button(page, 'Mostra navigazione')
  const hide = button(page, 'Comprimi navigazione')

  await navigation.waitFor()
  assert.equal(await sidebarState(page), 'expanded')
  assert.equal(await show.isVisible(), false)
  assert.deepEqual(
    await navigation.evaluate((node) => {
      const style = getComputedStyle(node)
      return { property: style.transitionProperty, duration: style.transitionDuration }
    }),
    { property: 'width', duration: '0.2s' }
  )

  await hide.click()
  await navigation.waitFor({ state: 'hidden' })
  await show.waitFor()
  assert.equal(await sidebarState(page), 'collapsed')
  assert.equal(await show.evaluate((node) => document.activeElement === node), true)
  const account = page.getByRole('button', { name: 'Menu account' })
  await account.waitFor({ state: 'hidden' })
  assert.equal(await account.count(), 0)
  await show.focus()
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('nav'))), false)

  await page.reload()
  await show.waitFor()
  assert.equal(await navigation.isVisible(), false)

  await show.click()
  await navigation.waitFor()
  await page.reload()
  await hide.waitFor()
  assert.equal(await navigation.isVisible(), true)
  assert.equal(await sidebarState(page), 'expanded')

  await hide.click()
  await navigation.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Apri navigazione').click()
  await navigation.waitFor()
  await button(page, 'Chiudi navigazione').click()
  await navigation.waitFor({ state: 'hidden' })

  assert.deepEqual(app.errors, [])
})
