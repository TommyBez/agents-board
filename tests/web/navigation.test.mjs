import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDatabase } from '../../lib/testing/database.mjs'
import { button, draft, link } from './space-fixtures.mjs'
import { workspace } from './workspace.mjs'

const { db, skip } = await testDatabase()
if (skip) throw new Error('test:web requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database')
const production = process.env.TEST_WEB_PRODUCTION === '1'
const visible = (locator) => locator.filter({ visible: true }).first()
const loading = (page, name) => visible(page.getByRole('status').filter({ hasText: name }))

async function held(page, run) {
  const waiting = []
  const handler = async (route) => {
    const headers = route.request().headers()
    const data = new URL(route.request().url()).pathname.startsWith('/api/') || (headers.rsc && !headers['next-router-prefetch'])
    if (!data) return route.continue()
    await new Promise((resolve) => waiting.push(resolve))
    await route.continue().catch(() => undefined)
  }
  await page.route('**/*', handler)
  page.setDefaultTimeout(1500)
  try {
    await run()
  } finally {
    page.setDefaultTimeout(20_000)
    await page.unroute('**/*', handler)
    waiting.forEach((release) => release())
  }
}

test(
  'navigation shows the destination before any server data arrives',
  { timeout: 180_000, skip: !production && 'prefetching needs the production build' },
  async (t) => {
    const app = await workspace(t, db)
    const page = await app.signIn('giulia')
    const title = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 }))
    const message = (text) => visible(page.getByRole('article').getByText(text, { exact: true }))

    await message('Benvenuti in T-Board.').waitFor()
    await button(page, 'Nuovo canale').click()
    await page.getByLabel('Nome del canale').fill('lancio-app')
    await button(page, 'Crea canale').click()
    await title('lancio-app').waitFor()
    await page.locator('textarea').filter({ visible: true }).first().fill('Primo messaggio del lancio')
    await button(page, 'Invia').click()
    await message('Primo messaggio del lancio').waitFor()
    await page.goto('/c/generale')
    await message('Benvenuti in T-Board.').waitFor()
    await page.waitForLoadState('load')
    await page.waitForTimeout(1000)

    const sidebar = await page.getByRole('navigation', { name: 'Workspace' }).elementHandle()
    await held(page, async () => {
      await link(page, 'lancio-app').click()
      await title('lancio-app').waitFor()
      await loading(page, 'Caricamento dei messaggi').waitFor()
      assert.equal(new URL(page.url()).pathname, '/c/lancio-app')
      assert.equal(await sidebar.evaluate((node) => node.isConnected && node.checkVisibility()), true)
    })
    await message('Primo messaggio del lancio').waitFor()
    await held(page, async () => {
      await link(page, 'generale').click()
      await title('generale').waitFor()
      await message('Benvenuti in T-Board.').waitFor()
    })

    const path = await draft(page, 'Aurora', 'anna')
    await page.goto('/c/generale')
    await page.waitForTimeout(1000)
    await held(page, async () => {
      await visible(page.getByRole('link', { name: /Spazi/ })).click()
      await loading(page, 'Caricamento degli spazi').waitFor()
    })
    await visible(page.getByRole('link', { name: /Aurora/ })).waitFor()
    await page.waitForTimeout(1000)
    await held(page, async () => {
      await visible(page.getByRole('link', { name: /Aurora/ })).click()
      await loading(page, 'Caricamento delle richieste').waitFor()
      assert.equal(new URL(page.url()).pathname, path)
    })
    await link(page, 'Persone e agenti').waitFor()
    await page.waitForTimeout(1000)
    await held(page, async () => {
      await link(page, 'Persone e agenti').click()
      await loading(page, 'Caricamento di persone e agenti').waitFor()
      assert.equal(await link(page, 'Persone e agenti').getAttribute('aria-current'), 'page')
      await link(page, 'Accessi').click()
      await loading(page, 'Caricamento degli accessi').waitFor()
      assert.equal(await link(page, 'Accessi').getAttribute('aria-current'), 'page')
    })
    await button(page, 'Sospendi spazio').waitFor()
    await page.goBack()
    await visible(page.getByRole('heading', { name: 'Chi può leggere' })).waitFor()

    await button(page, 'Menu account').click()
    await held(page, async () => {
      await link(page, 'Profilo').click()
      await title('Il tuo profilo').waitFor()
      await loading(page, 'Caricamento del profilo').waitFor()
    })
    await visible(page.getByLabel('Nome', { exact: true })).waitFor()
    assert.deepEqual(app.errors, [])
  },
)
