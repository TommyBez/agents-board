import assert from 'node:assert/strict'
import { test } from 'node:test'

import { draft, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, visible, workspace } from './helpers.mjs'

const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()

const sidebarState = async (page) => await page.evaluate(() => document.documentElement.dataset.sidebar)

const collapses = async (app) => {
  const page = await app.signIn('giulia')
  const navigation = page.getByRole('navigation', { name: 'Navigazione' })
  const show = button(page, 'Mostra navigazione')
  const hide = button(page, 'Comprimi navigazione')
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

  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.deepEqual(await transition(), { property: 'none', duration: '0s' })
  await hide.click()
  await navigation.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Apri navigazione').click()
  await navigation.waitFor()
  await button(page, 'Chiudi navigazione').click()
  await navigation.waitFor({ state: 'hidden' })
}

const countsOtherSpaces = async (app) => {
  const [giulia, elisa] = await Promise.all([app.memberPage('giulia'), app.memberPage('elisa')])
  const link = (name) => visible(elisa.getByRole('link', { name, exact: true }))
  const write = async (text) => {
    await visible(giulia.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(text)
    await button(giulia, 'Invia').click()
    await visible(giulia.getByRole('article').filter({ hasText: text }))
      .first()
      .waitFor()
  }
  const sweep = async () => {
    await elisa.clock.fastForward(60_000)
  }

  await elisa.clock.install()
  await elisa.goto('/spazi/interno/c/generale')
  await button(elisa, 'Cambia spazio Interno').waitFor()
  const aurora = await draft(giulia, 'Aurora')
  await send(app, giulia, 'Aurora', 'elisa@example.test')
  await sweep()
  await button(elisa, 'Cambia spazio Interno Novità in altri spazi').click()
  await link('Home 1 invito').click()
  await elisa.waitForURL('**/spazi')
  await button(elisa, 'Accetta e continua').click()
  await elisa.waitForURL(`${app.origin + aurora}/c/generale`)

  await elisa.goto('/spazi/interno/c/generale')
  await button(elisa, 'Cambia spazio Interno').waitFor()
  await giulia.goto(`${aurora}/c/generale`)
  await write('Prima bozza della guida')
  await sweep()
  const switcher = button(elisa, 'Cambia spazio Interno Novità in altri spazi')
  await switcher.click()
  await link('Aurora 1 non letto').waitFor()
  assert.equal(await link('Interno').getAttribute('aria-current'), 'true')
  assert.equal(await link('Home 1 invito').count(), 0)
  await elisa.keyboard.press('Escape')
  await write('Seconda bozza della guida')

  await elisa.goto('/spazi')
  const unread = elisa.getByRole('region', { name: 'Da leggere' }).getByRole('listitem')
  await unread.filter({ hasText: 'Seconda bozza della guida' }).waitFor()
  assert.equal(await unread.count(), 2)
  await visible(elisa.getByRole('navigation', { name: 'Navigazione' }).getByRole('link', { name: /^Aurora.* 2 non letti$/u })).waitFor()
  await checkLayout(elisa, 'spaces-overview')

  await elisa.goto('/spazi/interno/c/generale')
  await elisa.setViewportSize({ width: 390, height: 844 })
  await button(elisa, 'Apri navigazione').click()
  await switcher.click()
  await link('Aurora 2 non letti').click()
  await elisa.waitForURL(`${app.origin + aurora}/c/generale`)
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
