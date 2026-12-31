import assert from 'node:assert/strict'
import { test } from 'node:test'

import { draft, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, visible, workspace } from './helpers.mjs'

const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()

const sidebarState = async (page) => await page.evaluate(() => document.documentElement.dataset.sidebar)

const collapses = async (app) => {
  const page = await app.signIn('giulia')
  const navigation = page.getByRole('navigation', { name: 'Navigation' })
  const show = button(page, 'Show navigation')
  const hide = button(page, 'Collapse navigation')
  const transition = async () =>
    await navigation.evaluate((node) => {
      const style = getComputedStyle(node)
      return { property: style.transitionProperty, duration: style.transitionDuration }
    })

  await navigation.waitFor()
  assert.equal(await sidebarState(page), 'expanded')
  assert.equal(await show.isVisible(), false)
  assert.deepEqual(await transition(), { property: 'width', duration: '0.2s' })

  await hide.click()
  await navigation.waitFor({ state: 'hidden' })
  await show.waitFor()
  assert.equal(await sidebarState(page), 'collapsed')
  assert.equal(await show.evaluate((node) => document.activeElement === node), true)
  const account = page.getByRole('button', { name: 'Account menu' })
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

  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.deepEqual(await transition(), { property: 'none', duration: '0s' })
  await hide.click()
  await navigation.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Open navigation').click()
  await navigation.waitFor()
  await button(page, 'Close navigation').click()
  await navigation.waitFor({ state: 'hidden' })
}

const countsOtherSpaces = async (app) => {
  const [giulia, elisa] = await Promise.all([app.memberPage('giulia'), app.memberPage('elisa')])
  const link = (name) => visible(elisa.getByRole('link', { name, exact: true }))
  const write = async (text) => {
    await visible(giulia.getByRole('textbox', { name: 'Write in #general…' })).fill(text)
    await button(giulia, 'Send').click()
    await visible(giulia.getByRole('article').filter({ hasText: text }))
      .first()
      .waitFor()
  }
  const sweep = async () => {
    await elisa.clock.fastForward(60_000)
  }

  await elisa.clock.install()
  await elisa.goto('/spaces/internal/c/general')
  await button(elisa, 'Switch space Internal').waitFor()
  const aurora = await draft(giulia, 'Aurora')
  await send(app, giulia, 'Aurora', 'elisa@example.test')
  await sweep()
  await button(elisa, 'Switch space Internal Updates in other spaces').click()
  await link('Home 1 invitation').click()
  await elisa.waitForURL('**/spaces')
  await button(elisa, 'Accept and continue').click()
  await elisa.waitForURL(`${app.origin + aurora}/c/general`)

  await elisa.goto('/spaces/internal/c/general')
  await button(elisa, 'Switch space Internal').waitFor()
  await giulia.goto(`${aurora}/c/general`)
  await write('First draft of the guide')
  await sweep()
  const switcher = button(elisa, 'Switch space Internal Updates in other spaces')
  await switcher.click()
  await link('Aurora 1 unread').waitFor()
  assert.equal(await link('Internal').getAttribute('aria-current'), 'true')
  assert.equal(await link('Home 1 invitation').count(), 0)
  await elisa.keyboard.press('Escape')
  await write('Second draft of the guide')

  await elisa.goto('/spaces')
  const unread = elisa.getByRole('region', { name: 'Unread' }).getByRole('listitem')
  await unread.filter({ hasText: 'Second draft of the guide' }).waitFor()
  assert.equal(await unread.count(), 2)
  await visible(elisa.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: /^Aurora.* 2 unread$/u })).waitFor()
  await checkLayout(elisa, 'spaces-overview')

  await elisa.goto('/spaces/internal/c/general')
  await elisa.setViewportSize({ width: 390, height: 844 })
  await button(elisa, 'Open navigation').click()
  await switcher.click()
  await link('Aurora 2 unread').click()
  await elisa.waitForURL(`${app.origin + aurora}/c/general`)
}

test('the sidebar', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  await t.test('on a computer it collapses, stays collapsed after a reload and comes back', async () => {
    await collapses(app)
  })
  await t.test('the menu counts the unread items of the other space and shows an invitation', async () => {
    await countsOtherSpaces(app)
  })
  assert.deepEqual(app.errors, [])
})
